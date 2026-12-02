import type { AddressInfo } from "node:net";
import { AuthApiError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { createApp } from "./app";
import type { AdminClient } from "./supabase";

// A hand-rolled stand-in, like the teammates tests, but the submit endpoint
// touches four tables, so from() dispatches on the table name and each table
// mirrors exactly the chains the handler uses.

const CAPTURE_ID = "9f0d8a4e-3d2e-4e9f-9a4b-1c2d3e4f5a6b";

interface FakeCapture {
  id: string;
  organization_id: string;
  project_id: string;
  author_id: string;
  status: string;
  note_text: string | null;
}

interface FakeOptions {
  tokenValid?: boolean;
  // Omitted or null: the capture doesn't exist.
  capture?: FakeCapture | null;
  mediaKinds?: ("audio" | "photo" | "receipt")[];
  // The guarded update matched no row: another request won the race.
  updateReturnsNull?: boolean;
  activityInsertFails?: boolean;
  // Omitted: the caller has no membership row. null: a row without a name.
  memberName?: string | null;
}

function draftCapture(overrides: Partial<FakeCapture> = {}): FakeCapture {
  return {
    id: CAPTURE_ID,
    organization_id: "org-1",
    project_id: "project-1",
    author_id: "caller-1",
    status: "draft",
    note_text: "Tile is finished in the bathroom",
    ...overrides,
  };
}

function makeFakeSupabase(opts: FakeOptions) {
  const captureUpdates: Record<string, unknown>[] = [];
  const activityInserts: Record<string, unknown>[] = [];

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
        return {
          eq: () => ({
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
        eq: () =>
          Promise.resolve({
            data: (opts.mediaKinds ?? []).map((kind) => ({ kind })),
            error: null,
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
  };
}

// Starts the real app on a free port, posts once, and returns what came back.
async function postSubmit(
  supabase: AdminClient,
  init: { token?: string; captureId?: string },
) {
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase,
  }).listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (init.token !== undefined) {
      headers["Authorization"] = `Bearer ${init.token}`;
    }
    const response = await fetch(
      `http://127.0.0.1:${port}/captures/${init.captureId ?? CAPTURE_ID}/submit`,
      { method: "POST", headers, body: JSON.stringify({}) },
    );
    return {
      status: response.status,
      cacheControl: response.headers.get("cache-control"),
      json: (await response.json()) as Record<string, unknown>,
    };
  } finally {
    server.close();
  }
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
});
