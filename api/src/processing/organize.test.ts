import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";

import type { AiRunRecord } from "./deps";
import type { JobContext } from "./context";
import { anthropicCostUsd, organize, type OrganizeInput } from "./organize";
import { PROMPT_VERSION } from "./prompt";

const CONFIG = {
  anthropicModel: "test-model",
  anthropicInputUsdPerMtok: 2,
  anthropicOutputUsdPerMtok: 10,
  transcribeModel: "test-transcribe",
  transcribeUsdPerMinute: 0.0045,
};

const TASK_ID = "11111111-1111-4111-8111-111111111111";

const VALID_OUTPUT = {
  summary: "Tile finished in the bathroom.",
  changes: [
    {
      type: "task_status",
      task_id: TASK_ID,
      new_status: "done",
      reason: "'finished the tile'",
    },
  ],
  attention: null,
  client_update: null,
};

// A hand-rolled stand-in, like the fake AdminClient elsewhere: each entry in
// `replies` is the text Claude answers with, or "reject" to fail the call.
function makeFakeAnthropic(replies: (string | "##reject##")[]) {
  const calls: unknown[] = [];
  const client = {
    messages: {
      create: (request: unknown) => {
        calls.push(request);
        const reply = replies[calls.length - 1];
        if (reply === undefined) {
          return Promise.reject(new Error("unexpected extra Claude call"));
        }
        if (reply === "##reject##") {
          return Promise.reject(new Error("claude is down"));
        }
        return Promise.resolve({
          content: [{ type: "text", text: reply }],
          usage: { input_tokens: 1000, output_tokens: 200 },
        });
      },
    },
  };
  return { anthropic: client as unknown as Anthropic, calls };
}

function makeInput(): OrganizeInput {
  const context: JobContext = {
    jobName: "Kitchen remodel",
    targetDate: "2026-12-20",
    openTasks: [
      { id: TASK_ID, title: "Tile bathroom", status: "in_progress", due_date: null },
    ],
    audience: "client",
    today: "2026-12-02",
  };
  return {
    captureId: "9f0d8a4e-3d2e-4e9f-9a4b-1c2d3e4f5a6b",
    organizationId: "org-1",
    transcript: "Finished the tile in the bathroom today.",
    note: null,
    images: [],
    context,
  };
}

function makeRecorder() {
  const runs: AiRunRecord[] = [];
  return {
    runs,
    recordAiRun: (run: AiRunRecord) => {
      runs.push(run);
      return Promise.resolve();
    },
  };
}

describe("organize", () => {
  it("returns the validated output and records one run with tokens and cost", async () => {
    const { anthropic, calls } = makeFakeAnthropic([JSON.stringify(VALID_OUTPUT)]);
    const { runs, recordAiRun } = makeRecorder();

    const output = await organize({ anthropic, config: CONFIG, recordAiRun }, makeInput());

    expect(output).toEqual(VALID_OUTPUT);
    expect(calls).toHaveLength(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      kind: "organize",
      model: "test-model",
      promptVersion: PROMPT_VERSION,
      inputTokens: 1000,
      outputTokens: 200,
      error: null,
    });
    // 1000 in at $2/MTok + 200 out at $10/MTok
    expect(runs[0]?.costUsd).toBeCloseTo(0.004, 10);
  });

  it("keeps the attention sentence when the reply carries one", async () => {
    const withAttention = {
      ...VALID_OUTPUT,
      changes: [],
      attention: "Tile cost more than estimated and the project is behind.",
    };
    const { anthropic } = makeFakeAnthropic([JSON.stringify(withAttention)]);
    const { recordAiRun } = makeRecorder();

    const output = await organize({ anthropic, config: CONFIG, recordAiRun }, makeInput());

    expect(output).toEqual(withAttention);
  });

  it("rejects a reply without the attention field", async () => {
    const missingAttention = {
      summary: VALID_OUTPUT.summary,
      changes: VALID_OUTPUT.changes,
      client_update: VALID_OUTPUT.client_update,
    };
    const { anthropic, calls } = makeFakeAnthropic([
      JSON.stringify(missingAttention),
      JSON.stringify(VALID_OUTPUT),
    ]);
    const { recordAiRun } = makeRecorder();

    const output = await organize({ anthropic, config: CONFIG, recordAiRun }, makeInput());

    expect(output).toEqual(VALID_OUTPUT);
    expect(calls).toHaveLength(2);
  });

  it("retries once when the reply doesn't match the schema, recording both runs", async () => {
    const { anthropic, calls } = makeFakeAnthropic([
      JSON.stringify({ summary: "missing the rest" }),
      JSON.stringify(VALID_OUTPUT),
    ]);
    const { runs, recordAiRun } = makeRecorder();

    const output = await organize({ anthropic, config: CONFIG, recordAiRun }, makeInput());

    expect(output).toEqual(VALID_OUTPUT);
    expect(calls).toHaveLength(2);
    expect(runs).toHaveLength(2);
    // The failed attempt still gets its tokens and cost.
    expect(runs[0]).toMatchObject({
      error: "the reply did not match the expected shape",
      inputTokens: 1000,
    });
    expect(runs[1]).toMatchObject({ error: null });
  });

  it("fails after a second bad reply", async () => {
    const { anthropic, calls } = makeFakeAnthropic(["not json", "still not json"]);
    const { runs, recordAiRun } = makeRecorder();

    await expect(
      organize({ anthropic, config: CONFIG, recordAiRun }, makeInput()),
    ).rejects.toThrow(/failed validation twice/);
    expect(calls).toHaveLength(2);
    expect(runs).toHaveLength(2);
    expect(runs[0]?.error).toBe("the reply was not valid JSON");
    expect(runs[1]?.error).toBe("the reply was not valid JSON");
  });

  it("records a run with the error when the API call itself fails", async () => {
    const { anthropic } = makeFakeAnthropic(["##reject##"]);
    const { runs, recordAiRun } = makeRecorder();

    await expect(
      organize({ anthropic, config: CONFIG, recordAiRun }, makeInput()),
    ).rejects.toThrow("claude is down");
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ error: "claude is down", inputTokens: null });
  });
});

describe("anthropicCostUsd", () => {
  it("prices input and output tokens separately", () => {
    expect(anthropicCostUsd(1_000_000, 500_000, CONFIG)).toBeCloseTo(7, 10);
    expect(anthropicCostUsd(0, 0, CONFIG)).toBe(0);
  });
});
