import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import { describe, expect, it } from "vitest";

import type { AiRunRecord, CaptureRow, ProcessingDeps } from "./deps";
import {
  FRIENDLY_PROCESSING_ERROR,
  processCapture,
} from "./process-capture";
import type { AdminClient } from "../supabase";

// The same hand-rolled style as captures.test.ts: from() dispatches on the
// table name and each table mirrors exactly the chains the steps use.

const CAPTURE_ID = "9f0d8a4e-3d2e-4e9f-9a4b-1c2d3e4f5a6b";
const TASK_ID = "11111111-1111-4111-8111-111111111111";

const CONFIG = {
  anthropicModel: "test-model",
  anthropicInputUsdPerMtok: 2,
  anthropicOutputUsdPerMtok: 10,
  transcribeModel: "test-transcribe",
  transcribeUsdPerMinute: 0.0045,
};

const VALID_OUTPUT = {
  summary: "Tile finished; fixtures are on order.",
  changes: [
    {
      type: "task_status",
      task_id: TASK_ID,
      new_status: "done",
      reason: "'finished the tile'",
    },
  ],
  attention: null,
  client_update: "The bathroom tile is finished. Fixtures go in next.",
};

function processingCapture(overrides: Partial<CaptureRow> = {}): CaptureRow {
  return {
    id: CAPTURE_ID,
    organization_id: "org-1",
    project_id: "project-1",
    author_id: "crew-1",
    audience: "client",
    note_text: "Tile is finished in the bathroom",
    transcript: null,
    summary: null,
    attention: null,
    reviewed_at: null,
    reviewed_by: null,
    client_timezone: "America/New_York",
    status: "processing",
    attempts: 1,
    last_error: null,
    submitted_at: "2026-12-02T12:00:00.000Z",
    processing_started_at: "2026-12-02T12:00:01.000Z",
    idempotency_key: "3c9c2f67-9a31-4a5e-8e48-0d2f6a1b7c8d",
    created_at: "2026-12-02T11:59:00.000Z",
    ...overrides,
  };
}

interface FakeOptions {
  capture?: CaptureRow;
  claimReturnsNothing?: boolean;
  tasks?: { id: string; title: string; status: string; due_date: string | null }[];
  audioRow?: {
    storage_path: string;
    mime_type: string | null;
    duration_seconds: number | null;
  } | null;
  memberName?: string | null;
}

function makeFakeSupabase(opts: FakeOptions) {
  const captureUpdates: Record<string, unknown>[] = [];
  const saveCalls: Record<string, unknown>[] = [];
  const rpcCalls: string[] = [];

  const tables: Record<string, unknown> = {
    projects: {
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({
              data: { name: "Kitchen remodel", target_date: "2026-12-20" },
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
              Promise.resolve({ data: opts.tasks ?? [], error: null }),
          }),
        }),
      }),
    },
    capture_media: {
      select: () => ({
        eq: () => ({
          // transcribe: ...eq("kind", "audio").maybeSingle()
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: opts.audioRow ?? null, error: null }),
          }),
          // images: ...order("position")
          order: () => Promise.resolve({ data: [], error: null }),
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
    captures: {
      update: (payload: Record<string, unknown>) => {
        captureUpdates.push(payload);
        // Both chains exist: .eq("id") for the transcript save, and
        // .eq("id").eq("status") for the failure path.
        const done = Promise.resolve({ error: null });
        return {
          eq: () => Object.assign(done, { eq: () => done }),
        };
      },
    },
  };

  const fake = {
    from: (table: string) => tables[table],
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push(fn);
      if (fn === "claim_capture") {
        return Promise.resolve({
          data:
            opts.claimReturnsNothing === true
              ? []
              : [opts.capture ?? processingCapture()],
          error: null,
        });
      }
      saveCalls.push(args);
      return Promise.resolve({ data: null, error: null });
    },
    storage: {
      from: () => ({
        download: () =>
          Promise.resolve({ data: new Blob(["audio-bytes"]), error: null }),
      }),
    },
  };

  return {
    supabase: fake as unknown as AdminClient,
    captureUpdates,
    saveCalls,
    rpcCalls,
  };
}

function makeFakeAnthropic(replies: (string | "##reject##")[]) {
  const client = {
    messages: {
      create: (() => {
        let call = 0;
        return () => {
          const reply = replies[call++];
          if (reply === undefined || reply === "##reject##") {
            return Promise.reject(new Error("claude is down"));
          }
          return Promise.resolve({
            content: [{ type: "text", text: reply }],
            usage: { input_tokens: 1000, output_tokens: 200 },
          });
        };
      })(),
    },
  };
  return client as unknown as Anthropic;
}

function makeDeps(
  opts: FakeOptions & { replies?: (string | "##reject##")[]; openai?: OpenAI | null },
) {
  const { supabase, captureUpdates, saveCalls, rpcCalls } =
    makeFakeSupabase(opts);
  const runs: AiRunRecord[] = [];
  const deps: ProcessingDeps = {
    supabase,
    anthropic: makeFakeAnthropic(opts.replies ?? [JSON.stringify(VALID_OUTPUT)]),
    openai: opts.openai ?? null,
    config: CONFIG,
    recordAiRun: (run) => {
      runs.push(run);
      return Promise.resolve();
    },
  };
  return { deps, captureUpdates, saveCalls, rpcCalls, runs };
}

const OPEN_TASKS = [
  { id: TASK_ID, title: "Tile bathroom", status: "in_progress", due_date: null },
];

describe("processCapture", () => {
  it("does nothing when the claim returns no row", async () => {
    const { deps, captureUpdates, saveCalls, runs } = makeDeps({
      claimReturnsNothing: true,
    });

    await processCapture(deps, CAPTURE_ID);

    expect(captureUpdates).toHaveLength(0);
    expect(saveCalls).toHaveLength(0);
    expect(runs).toHaveLength(0);
  });

  it("saves the checked results through save_capture_results", async () => {
    const { deps, captureUpdates, saveCalls, runs } = makeDeps({
      tasks: OPEN_TASKS,
      memberName: "Pat Mason",
      audioRow: {
        storage_path: "org-1/project-1/cap-1/voice.m4a",
        mime_type: "audio/mp4",
        duration_seconds: 30,
      },
      // No OpenAI client: the audio is skipped, and that is recorded.
      openai: null,
    });

    await processCapture(deps, CAPTURE_ID);

    expect(saveCalls).toHaveLength(1);
    const call = saveCalls[0] as {
      p_capture_id: string;
      p_summary: string;
      p_attention: string | null;
      p_activity_summary: string;
      p_changes: Record<string, unknown>[];
    };
    expect(call.p_capture_id).toBe(CAPTURE_ID);
    expect(call.p_summary).toBe(VALID_OUTPUT.summary);
    expect(call.p_attention).toBeNull();
    expect(call.p_changes).toEqual([
      {
        tier: 2,
        type: "task_status",
        target_id: TASK_ID,
        before: { status: "in_progress" },
        after: { status: "done" },
        reason: "'finished the tile'",
        flags: [],
      },
      {
        tier: 3,
        type: "client_update",
        target_id: null,
        before: null,
        after: { text: VALID_OUTPUT.client_update, photo_paths: [] },
        reason: null,
        flags: [],
      },
    ]);

    // The skip was recorded as the transcribe run's error; organize ran.
    expect(runs.map((run) => [run.kind, run.error])).toEqual([
      ["transcribe", "OPENAI_API_KEY not set — audio skipped"],
      ["organize", null],
    ]);
    // Nothing failed and no transcript existed, so captures was not updated
    // outside the save function.
    expect(captureUpdates).toHaveLength(0);
  });

  it("passes the heads-up to save_capture_results, never to activity", async () => {
    const attention = "Tile cost more than estimated and the project is behind.";
    const { deps, saveCalls } = makeDeps({
      tasks: OPEN_TASKS,
      memberName: "Pat Mason",
      replies: [JSON.stringify({ ...VALID_OUTPUT, changes: [], attention })],
    });

    await processCapture(deps, CAPTURE_ID);

    const call = saveCalls[0] as {
      p_attention: string | null;
      p_activity_summary: string;
      p_changes: Record<string, unknown>[];
    };
    expect(call.p_attention).toBe(attention);
    // The heads-up is a capture field for owner and office: it never becomes
    // a proposed change and never shows in the activity feed crew can read.
    expect(call.p_changes.filter((c) => c.tier !== 3)).toEqual([]);
    expect(call.p_activity_summary).not.toContain("cost");
  });

  it("writes a content-free activity line, not the summary", async () => {
    const { deps, saveCalls } = makeDeps({
      tasks: OPEN_TASKS,
      memberName: "Pat Mason",
    });

    await processCapture(deps, CAPTURE_ID);

    const call = saveCalls[0] as {
      p_activity_summary: string;
      p_summary: string;
    };
    expect(call.p_activity_summary).toBe(
      "Pat Mason's update is ready for review",
    );
    // Crew read all team activity, so neither the summary nor the client
    // text may leak into it.
    expect(call.p_activity_summary).not.toContain(call.p_summary);
    expect(call.p_activity_summary).not.toContain("tile");
  });

  it("saves the transcript as soon as transcription succeeds", async () => {
    const openai = {
      audio: {
        transcriptions: {
          create: () =>
            Promise.resolve({ text: "Finished the tile in the bathroom." }),
        },
      },
    } as unknown as OpenAI;
    const { deps, captureUpdates, runs } = makeDeps({
      tasks: OPEN_TASKS,
      memberName: "Pat Mason",
      audioRow: {
        storage_path: "org-1/project-1/cap-1/voice.m4a",
        mime_type: "audio/mp4",
        duration_seconds: 30,
      },
      openai,
    });

    await processCapture(deps, CAPTURE_ID);

    expect(captureUpdates).toEqual([
      { transcript: "Finished the tile in the bathroom." },
    ]);
    const transcribeRun = runs.find((run) => run.kind === "transcribe");
    expect(transcribeRun).toMatchObject({ error: null, audioSeconds: 30 });
    // 30 seconds at $0.0045 a minute
    expect(transcribeRun?.costUsd).toBeCloseTo(0.00225, 10);
  });

  it("marks the capture failed with the friendly message, keeping details in the run", async () => {
    const { deps, captureUpdates, saveCalls, runs } = makeDeps({
      tasks: OPEN_TASKS,
      memberName: "Pat Mason",
      replies: ["##reject##"],
    });

    await processCapture(deps, CAPTURE_ID);

    expect(saveCalls).toHaveLength(0);
    expect(captureUpdates).toEqual([
      { status: "failed", last_error: FRIENDLY_PROCESSING_ERROR },
    ]);
    // The real reason lives in the recorded run, not in what crew can read.
    expect(FRIENDLY_PROCESSING_ERROR).not.toContain("claude is down");
    expect(runs.find((run) => run.kind === "organize")?.error).toBe(
      "claude is down",
    );
  });
});
