import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { Database, Json } from "@sharedlook/shared";

import type { ApiConfig } from "../config";
import type { AdminClient } from "../supabase";

export type CaptureRow = Database["public"]["Tables"]["captures"]["Row"];

export type ProcessingConfig = Pick<
  ApiConfig,
  | "anthropicModel"
  | "anthropicInputUsdPerMtok"
  | "anthropicOutputUsdPerMtok"
  | "transcribeModel"
  | "transcribeUsdPerMinute"
>;

// One row for public.ai_runs. Every AI call gets one — successes, the
// bad-JSON retry and errored calls alike — with tokens and cost when known.
export interface AiRunRecord {
  organizationId: string;
  captureId: string;
  kind: "transcribe" | "organize";
  model: string;
  promptVersion: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  audioSeconds: number | null;
  costUsd: number | null;
  durationMs: number;
  rawOutput: Json | null;
  error: string | null;
}

// Everything a processing step may need, handed in by the caller: index.ts
// builds the real thing once, tests build fakes, and scripts/try-capture.ts
// swaps recordAiRun for a collector so a dry run saves nothing.
export interface ProcessingDeps {
  supabase: AdminClient;
  // null while OPENAI_API_KEY is empty: audio is skipped, typed notes work.
  openai: OpenAI | null;
  anthropic: Anthropic;
  config: ProcessingConfig;
  recordAiRun: (run: AiRunRecord) => Promise<void>;
}

// The one place the real AI clients are constructed. The keys live only in
// the clients; nothing here may log them.
export function createProcessingDeps(
  config: ApiConfig,
  supabase: AdminClient,
): ProcessingDeps {
  const anthropic = new Anthropic({
    apiKey: config.anthropicApiKey,
    timeout: 60_000,
  });
  const openai =
    config.openaiApiKey === ""
      ? null
      : new OpenAI({ apiKey: config.openaiApiKey, timeout: 60_000 });

  return {
    supabase,
    openai,
    anthropic,
    config,
    recordAiRun: async (run) => {
      const inserted = await supabase.from("ai_runs").insert({
        organization_id: run.organizationId,
        capture_id: run.captureId,
        kind: run.kind,
        model: run.model,
        prompt_version: run.promptVersion,
        input_tokens: run.inputTokens,
        output_tokens: run.outputTokens,
        audio_seconds: run.audioSeconds,
        cost_usd: run.costUsd,
        duration_ms: run.durationMs,
        raw_output: run.rawOutput,
        error: run.error,
      });
      if (inserted.error !== null) {
        // Losing a cost row shouldn't fail the capture.
        console.error("ai_runs insert failed:", inserted.error.message);
      }
    },
  };
}
