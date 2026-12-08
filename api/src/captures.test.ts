import type { AddressInfo } from "node:net";
import { AuthApiError } from "@supabase/supabase-js";
import type OpenAI from "openai";
import { describe, expect, it } from "vitest";

import { createApp } from "./app";
import type { CaptureAiDeps } from "./captures";
import type { AiRunRecord } from "./processing/deps";
import type { AdminClient } from "./supabase";

// A hand-rolled stand-in, like the teammates tests, but these endpoints
// touch six tables plus storage, so from() dispatches on the table name and
// each table mirrors exactly the chains the handlers use.

const CAPTURE_ID = "9f0d8a4e-3d2e-4e9f-9a4b-1c2d3e4f5a6b";

const NEW_AUDIO = {
  id: "media-2",
  storage_path: "org-1/cap-1/voice-bbb.webm",
  created_at: "2026-12-08T10:05:00+00:00",
};
const OLD_AUDIO = {
  id: "media-1",
  storage_path: "org-1/cap-1/voice-aaa.webm",
  created_at: "2026-12-08T10:00:00+00:00",
};

interface FakeCapture {
  id: string;
  organization_id: string;
  project_id: string;
  author_id: string;
  status: string;
  note_text: string | null;
  audience: string;
  client_timezone: string | null;
  submitted_at: string | null;
}

interface FakeAudioRow {
  id: string;
  storage_path: string;
  created_at: string;
}

interface FakeOptions {
  tokenValid?: boolean;
  // Omitted or null: the capture doesn't exist.
  capture?: FakeCapture | null;
  mediaKinds?: ("audio" | "photo" | "receipt")[];
  // The audio rows the transcribe and delete endpoints see. Mutated by the
  // fake delete, so cleanup is observable.
  audioRows?: FakeAudioRow[];
  // The guarded update matched no row: another request won the race.
  updateReturnsNull?: boolean;
  activityInsertFails?: boolean;
  // Omitted: the caller has no membership row. null: a row without a name.
  memberName?: string | null;
}

interface FakeAiOptions {
  // No OPENAI_API_KEY configured.
  openaiMissing?: boolean;
  transcriptionFails?: boolean;
  transcriptionText?: string;
}

function draftCapture(overrides: Partial<FakeCapture> = {}): FakeCapture {
  return {
    id: CAPTURE_ID,
    organization_id: "org-1",
    project_id: "project-1",
    author_id: "caller-1",
    status: "draft",
    note_text: "Tile is finished in the bathroom",
    audience: "internal",
    client_timezone: "America/Chicago",
    submitted_at: null,
    ...overrides,
  };
}

function makeFakeSupabase(opts: FakeOptions) {
  const captureUpdates: Record<string, unknown>[] = [];
  const activityInserts: Record<string, unknown>[] = [];
  const storageRemoved: string[][] = [];
  const mediaDeletes: string[][] = [];
  const downloads: string[] = [];
  const audioRows: FakeAudioRow[] = [...(opts.audioRows ?? [])];

  const tables: Record<string, unknown> = {
    captures: {
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({ data: opts.capture ?? null, error: null }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        captureUpdates.push(payload);
        // One chain for the plain transcript writes (awaited after .eq())
        // and one for submit's guarded flip (.eq().eq().select()).
        const done = Promise.resolve({ error: null });
        return {
          eq: () =>
            Object.assign(done, {
              eq: () => ({
                select: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data:
                        opts.updateReturnsNull === true
                          ? null
                          : { id: CAPTURE_ID },
                      error: null,
                    }),
                }),
              }),
            }),
        };
      },
    },
    capture_media: {
      select: () => ({
        eq: () => {
          // Awaited directly by submit (all kinds); the second .eq narrows
          // to audio for the transcribe and delete endpoints, and the
          // transcribe step itself finishes that chain with .maybeSingle().
          const kinds = Promise.resolve({
            data: (opts.mediaKinds ?? []).map((kind) => ({ kind })),
            error: null,
          });
          return Object.assign(kinds, {
            eq: () => {
              const all = Promise.resolve({ data: [...audioRows], error: null });
              return Object.assign(all, {
                maybeSingle: () =>
                  Promise.resolve(
                    audioRows.length > 1
                      ? {
                          data: null,
                          error: { message: "more than one row returned" },
                        }
                      : {
                          data:
                            audioRows[0] === undefined
                              ? null
                              : {
                                  storage_path: audioRows[0].storage_path,
                                  mime_type: "audio/webm",
                                  duration_seconds: 30,
                                },
                          error: null,
                        },
                  ),
              });
            },
          });
        },
      }),
      delete: () => ({
        in: (_column: string, ids: string[]) => {
          mediaDeletes.push(ids);
          for (const id of ids) {
            const index = audioRows.findIndex((row) => row.id === id);
            if (index >= 0) audioRows.splice(index, 1);
          }
          return Promise.resolve({ error: null });
        },
      }),
    },
    projects: {
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({
              data: { name: "Kitchen remodel", target_date: null },
              error: null,
            }),
        }),
      }),
    },
    tasks: {
      select: () => ({
        eq: () => ({
          neq: () => ({
            order: () =>
              Promise.resolve({
                data: [
                  {
                    id: "task-1",
                    title: "Tile bathroom",
                    status: "in_progress",
                    due_date: null,
                  },
                ],
                error: null,
              }),
          }),
        }),
      }),
    },
    memberships: {
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data:
                  opts.memberName === undefined
                    ? null
                    : { full_name: opts.memberName },
                error: null,
              }),
          }),
        }),
      }),
    },
    activity: {
      insert: (row: Record<string, unknown>) => {
        activityInserts.push(row);
        return Promise.resolve({
          error:
            opts.activityInsertFails === true
              ? { message: "insert failed" }
              : null,
        });
      },
    },
  };

  const fake = {
    from: (table: string) => tables[table],
    storage: {
      from: () => ({
        download: (storagePath: string) => {
          downloads.push(storagePath);
          return Promise.resolve({
            data: new Blob(["fake audio bytes"]),
            error: null,
          });
        },
        remove: (paths: string[]) => {
          storageRemoved.push(paths);
          return Promise.resolve({ data: null, error: null });
        },
      }),
    },
    auth: {
      getUser: () =>
        Promise.resolve(
          opts.tokenValid === true
            ? { data: { user: { id: "caller-1" } }, error: null }
            : {
                data: { user: null },
                error: new AuthApiError("invalid JWT", 401, "bad_jwt"),
              },
        ),
    },
  };

  return {
    supabase: fake as unknown as AdminClient,
    captureUpdates,
    activityInserts,
    storageRemoved,
    mediaDeletes,
    downloads,
  };
}

function makeFakeAi(opts: FakeAiOptions = {}) {
  const aiRuns: AiRunRecord[] = [];
  const openai =
    opts.openaiMissing === true
      ? null
      : ({
          audio: {
            transcriptions: {
              create: () =>
                opts.transcriptionFails === true
                  ? Promise.reject(new Error("openai is down"))
                  : Promise.resolve({
                      text: opts.transcriptionText ?? "raw words from the model",
                    }),
            },
          },
        } as unknown as OpenAI);
  const ai: CaptureAiDeps = {
    openai,
    config: {
      anthropicModel: "test-model",
      anthropicInputUsdPerMtok: 0,
      anthropicOutputUsdPerMtok: 0,
      transcribeModel: "test-transcribe",
      transcribeUsdPerMinute: 0.006,
    },
    recordAiRun: (run: AiRunRecord) => {
      aiRuns.push(run);
      return Promise.resolve();
    },
  };
  return { ai, aiRuns };
}

function startServer(supabase: AdminClient, ai?: CaptureAiDeps) {
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase,
    ai,
  }).listen(0);
  const { port } = server.address() as AddressInfo;
  return { server, port };
}

async function request(
  port: number,
  method: "POST" | "DELETE",
  pathname: string,
  init: { token?: string; body?: unknown },
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (init.token !== undefined) {
    headers["Authorization"] = `Bearer ${init.token}`;
  }
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers,
    body: JSON.stringify(init.body ?? {}),
  });
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    json: (await response.json()) as Record<string, unknown>,
  };
}

// Starts the real app on a free port, calls once, and returns what came back.
async function callOnce(
  supabase: AdminClient,
  method: "POST" | "DELETE",
  pathname: string,
  init: { token?: string; body?: unknown },
  ai?: CaptureAiDeps,
) {
  const { server, port } = startServer(supabase, ai);
  try {
    return await request(port, method, pathname, init);
  } finally {
    server.close();
  }
}

function postSubmit(
  supabase: AdminClient,
  init: { token?: string; captureId?: string; body?: unknown },
) {
  return callOnce(
    supabase,
    "POST",
    `/captures/${init.captureId ?? CAPTURE_ID}/submit`,
    init,
  );
}

function postTranscribe(
  supabase: AdminClient,
  ai: CaptureAiDeps,
  init: { token?: string; captureId?: string },
) {
  return callOnce(
    supabase,
    "POST",
    `/captures/${init.captureId ?? CAPTURE_ID}/transcribe`,
    init,
    ai,
  );
}

function deleteAudio(
  supabase: AdminClient,
  init: { token?: string; captureId?: string },
) {
  return callOnce(
    supabase,
    "DELETE",
    `/captures/${init.captureId ?? CAPTURE_ID}/audio`,
    init,
  );
}

describe("POST /captures/:id/submit", () => {
  it("returns 401 without a token", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({});
    const result = await postSubmit(supabase, {});

    expect(result.status).toBe(401);
    expect(result.json).toEqual({ error: "Sign in to do this." });
    expect(captureUpdates).toHaveLength(0);
  });

  it("returns 401 for a token Supabase rejects", async () => {
    const { supabase } = makeFakeSupabase({ tokenValid: false });
    const result = await postSubmit(supabase, { token: "garbage" });

    expect(result.status).toBe(401);
  });

  it("returns 404 for an id that isn't a uuid, without touching the table", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
    });
    const result = await postSubmit(supabase, {
      token: "t",
      captureId: "not-a-uuid",
    });

    expect(result.status).toBe(404);
    expect(result.json).toEqual({ error: "Update not found." });
    expect(captureUpdates).toHaveLength(0);
  });

  it("returns 404 when the capture doesn't exist", async () => {
    const { supabase } = makeFakeSupabase({ tokenValid: true, capture: null });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(404);
    expect(result.json).toEqual({ error: "Update not found." });
  });

  it("answers someone else's capture exactly like a missing one", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ author_id: "someone-else" }),
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(404);
    expect(result.json).toEqual({ error: "Update not found." });
    expect(captureUpdates).toHaveLength(0);
  });

  it("returns 409 when the capture was already submitted", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ status: "pending" }),
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(409);
    expect(result.json).toEqual({ error: "This update was already sent." });
    expect(captureUpdates).toHaveLength(0);
  });

  it("returns 400 when there is no note, no audio and no photos", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ note_text: "   " }),
      mediaKinds: [],
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(400);
    expect(result.json).toEqual({
      error: "Add a note, a voice note, or a photo before sending.",
    });
    expect(captureUpdates).toHaveLength(0);
  });

  it("submits a note-only capture and writes the activity row", async () => {
    const { supabase, captureUpdates, activityInserts } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(202);
    expect(result.cacheControl).toBe("no-store");
    expect(result.json).toEqual({ status: "pending" });

    expect(captureUpdates).toHaveLength(1);
    expect(captureUpdates[0]).toMatchObject({ status: "pending" });
    expect(
      Date.parse(captureUpdates[0]?.["submitted_at"] as string),
    ).not.toBeNaN();

    expect(activityInserts).toEqual([
      {
        organization_id: "org-1",
        project_id: "project-1",
        actor_id: "caller-1",
        capture_id: CAPTURE_ID,
        type: "capture_submitted",
        summary: "Pat Mason sent an update",
        visibility: "team",
      },
    ]);
  });

  it("accepts a capture with only a receipt", async () => {
    const { supabase } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ note_text: null }),
      mediaKinds: ["receipt"],
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(202);
  });

  it("returns 409 when another request wins the race, with no activity row", async () => {
    const { supabase, activityInserts } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      updateReturnsNull: true,
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(409);
    expect(result.json).toEqual({ error: "This update was already sent." });
    expect(activityInserts).toHaveLength(0);
  });

  it("still returns 202 when the activity insert fails", async () => {
    const { supabase, activityInserts } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      activityInsertFails: true,
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(202);
    expect(activityInserts).toHaveLength(1);
  });

  it("falls back to 'A teammate' when the caller has no stored name", async () => {
    const { supabase, activityInserts } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      memberName: null,
    });
    const result = await postSubmit(supabase, { token: "t" });

    expect(result.status).toBe(202);
    expect(activityInserts[0]).toMatchObject({
      summary: "A teammate sent an update",
    });
  });

  it("saves the corrected transcript before the flip when audio is attached", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      mediaKinds: ["audio", "photo"],
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, {
      token: "t",
      body: { transcript: "  We finished the tile today.  " },
    });

    expect(result.status).toBe(202);
    expect(captureUpdates).toHaveLength(2);
    expect(captureUpdates[0]).toEqual({
      transcript: "We finished the tile today.",
    });
    expect(captureUpdates[1]).toMatchObject({ status: "pending" });
  });

  it("ignores a transcript when the capture has no audio", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      mediaKinds: ["photo"],
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, {
      token: "t",
      body: { transcript: "words nobody spoke" },
    });

    expect(result.status).toBe(202);
    expect(captureUpdates).toHaveLength(1);
    expect(captureUpdates[0]).toMatchObject({ status: "pending" });
  });

  it("never saves an empty transcript", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      mediaKinds: ["audio"],
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, {
      token: "t",
      body: { transcript: "   " },
    });

    expect(result.status).toBe(202);
    expect(captureUpdates).toHaveLength(1);
    expect(captureUpdates[0]).toMatchObject({ status: "pending" });
  });

  it("returns 400 for a transcript over 5,000 characters", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      mediaKinds: ["audio"],
      memberName: "Pat Mason",
    });
    const result = await postSubmit(supabase, {
      token: "t",
      body: { transcript: "x".repeat(5001) },
    });

    expect(result.status).toBe(400);
    expect(result.json).toEqual({
      error: "The transcript is too long — shorten it and send again.",
    });
    expect(captureUpdates).toHaveLength(0);
  });
});

describe("POST /captures/:id/transcribe", () => {
  it("returns 401 without a token", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({});
    const { ai } = makeFakeAi();
    const result = await postTranscribe(supabase, ai, {});

    expect(result.status).toBe(401);
    expect(captureUpdates).toHaveLength(0);
  });

  it("answers someone else's capture exactly like a missing one", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ author_id: "someone-else" }),
      audioRows: [NEW_AUDIO],
    });
    const { ai, aiRuns } = makeFakeAi();
    const result = await postTranscribe(supabase, ai, { token: "t" });

    expect(result.status).toBe(404);
    expect(result.json).toEqual({ error: "Update not found." });
    expect(captureUpdates).toHaveLength(0);
    expect(aiRuns).toHaveLength(0);
  });

  it("returns 409 when the capture was already sent", async () => {
    const { supabase } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ status: "pending" }),
      audioRows: [NEW_AUDIO],
    });
    const { ai } = makeFakeAi();
    const result = await postTranscribe(supabase, ai, { token: "t" });

    expect(result.status).toBe(409);
    expect(result.json).toEqual({ error: "This update was already sent." });
  });

  it("returns 400 when the capture has no recording", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      audioRows: [],
    });
    const { ai } = makeFakeAi();
    const result = await postTranscribe(supabase, ai, { token: "t" });

    expect(result.status).toBe(400);
    expect(result.json).toEqual({ error: "Record a voice note first." });
    expect(captureUpdates).toHaveLength(0);
  });

  it("transcribes the recording, saves the raw text and returns it", async () => {
    const { supabase, captureUpdates, storageRemoved, downloads } =
      makeFakeSupabase({
        tokenValid: true,
        capture: draftCapture(),
        audioRows: [NEW_AUDIO],
      });
    const { ai, aiRuns } = makeFakeAi({ transcriptionText: "Tile is done." });
    const result = await postTranscribe(supabase, ai, { token: "t" });

    expect(result.status).toBe(200);
    expect(result.cacheControl).toBe("no-store");
    expect(result.json).toEqual({ transcript: "Tile is done." });

    // The old transcript is cleared first, then the fresh one saved.
    expect(captureUpdates).toEqual([
      { transcript: null },
      { transcript: "Tile is done." },
    ]);
    expect(storageRemoved).toHaveLength(0);
    expect(downloads).toEqual([NEW_AUDIO.storage_path]);

    expect(aiRuns).toHaveLength(1);
    expect(aiRuns[0]).toMatchObject({
      organizationId: "org-1",
      captureId: CAPTURE_ID,
      kind: "transcribe",
      model: "test-transcribe",
      audioSeconds: 30,
      error: null,
    });
    // 30 seconds at $0.006 a minute.
    expect(aiRuns[0]?.costUsd).toBeCloseTo(0.003, 10);
  });

  it("deletes older recordings and transcribes only the newest", async () => {
    const { supabase, storageRemoved, mediaDeletes, downloads } =
      makeFakeSupabase({
        tokenValid: true,
        capture: draftCapture(),
        audioRows: [OLD_AUDIO, NEW_AUDIO],
      });
    const { ai } = makeFakeAi();
    const result = await postTranscribe(supabase, ai, { token: "t" });

    expect(result.status).toBe(200);
    expect(storageRemoved).toEqual([[OLD_AUDIO.storage_path]]);
    expect(mediaDeletes).toEqual([[OLD_AUDIO.id]]);
    expect(downloads).toEqual([NEW_AUDIO.storage_path]);
  });

  it("returns a null transcript when no OpenAI key is configured", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      audioRows: [NEW_AUDIO],
    });
    const { ai, aiRuns } = makeFakeAi({ openaiMissing: true });
    const result = await postTranscribe(supabase, ai, { token: "t" });

    expect(result.status).toBe(200);
    expect(result.json).toEqual({ transcript: null });
    // Cleared, but nothing saved back.
    expect(captureUpdates).toEqual([{ transcript: null }]);
    expect(aiRuns).toHaveLength(1);
    expect(aiRuns[0]?.error).toContain("OPENAI_API_KEY not set");
  });

  it("returns 502 with a plain message when transcription fails", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      audioRows: [NEW_AUDIO],
    });
    const { ai, aiRuns } = makeFakeAi({ transcriptionFails: true });
    const result = await postTranscribe(supabase, ai, { token: "t" });

    expect(result.status).toBe(502);
    expect(result.json).toEqual({
      error: "We couldn't transcribe the voice note — you can type it instead.",
    });
    // The failed run is still recorded, and no transcript survives.
    expect(captureUpdates).toEqual([{ transcript: null }]);
    expect(aiRuns).toHaveLength(1);
    expect(aiRuns[0]?.error).toBe("openai is down");
  });

  it("returns 429 after 30 requests in an hour from one user", async () => {
    // One server on purpose: the limiter's counters live in the app, and the
    // limiter runs before the handler, so these cheap 409s count too.
    const { supabase } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ status: "pending" }),
    });
    const { ai } = makeFakeAi();
    const { server, port } = startServer(supabase, ai);
    try {
      for (let call = 1; call <= 30; call += 1) {
        const result = await request(
          port,
          "POST",
          `/captures/${CAPTURE_ID}/transcribe`,
          { token: "t" },
        );
        expect(result.status).toBe(409);
      }
      const limited = await request(
        port,
        "POST",
        `/captures/${CAPTURE_ID}/transcribe`,
        { token: "t" },
      );
      expect(limited.status).toBe(429);
      expect(limited.json).toEqual({
        error: "Too many voice notes this hour — wait a bit and try again.",
      });
    } finally {
      server.close();
    }
  });
});

describe("DELETE /captures/:id/audio", () => {
  it("returns 401 without a token", async () => {
    const { supabase, captureUpdates } = makeFakeSupabase({});
    const result = await deleteAudio(supabase, {});

    expect(result.status).toBe(401);
    expect(captureUpdates).toHaveLength(0);
  });

  it("answers someone else's capture exactly like a missing one", async () => {
    const { supabase, storageRemoved } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ author_id: "someone-else" }),
      audioRows: [NEW_AUDIO],
    });
    const result = await deleteAudio(supabase, { token: "t" });

    expect(result.status).toBe(404);
    expect(result.json).toEqual({ error: "Update not found." });
    expect(storageRemoved).toHaveLength(0);
  });

  it("returns 409 when the capture was already sent", async () => {
    const { supabase, storageRemoved } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture({ status: "pending" }),
      audioRows: [NEW_AUDIO],
    });
    const result = await deleteAudio(supabase, { token: "t" });

    expect(result.status).toBe(409);
    expect(storageRemoved).toHaveLength(0);
  });

  it("removes the recording's row and file and clears the transcript", async () => {
    const { supabase, captureUpdates, storageRemoved, mediaDeletes } =
      makeFakeSupabase({
        tokenValid: true,
        capture: draftCapture(),
        audioRows: [NEW_AUDIO],
      });
    const result = await deleteAudio(supabase, { token: "t" });

    expect(result.status).toBe(200);
    expect(result.cacheControl).toBe("no-store");
    expect(result.json).toEqual({ ok: true });
    expect(storageRemoved).toEqual([[NEW_AUDIO.storage_path]]);
    expect(mediaDeletes).toEqual([[NEW_AUDIO.id]]);
    expect(captureUpdates).toEqual([{ transcript: null }]);
  });

  it("still succeeds when there is no recording to delete", async () => {
    const { supabase, captureUpdates, storageRemoved } = makeFakeSupabase({
      tokenValid: true,
      capture: draftCapture(),
      audioRows: [],
    });
    const result = await deleteAudio(supabase, { token: "t" });

    expect(result.status).toBe(200);
    expect(storageRemoved).toHaveLength(0);
    expect(captureUpdates).toEqual([{ transcript: null }]);
  });
});
