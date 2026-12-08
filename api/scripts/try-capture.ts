// Prompt tuning: run the AI steps (transcribe, images, context, organize,
// checks) on an existing capture and print what would be proposed, plus the
// cost — without claiming, saving or changing its status.
//
//   npm run try:capture -- <captureId>

import { loadConfig } from "../src/config";
import { createProcessingDeps, type AiRunRecord } from "../src/processing/deps";
import { analyzeCapture } from "../src/processing/process-capture";
import { createAdminClient } from "../src/supabase";

const captureId = process.argv[2];
if (captureId === undefined || captureId === "") {
  console.error("Usage: npm run try:capture -- <captureId>");
  process.exit(1);
}

const config = loadConfig();
const supabase = createAdminClient(config);

// Instead of inserting ai_runs rows, collect them for the printout: a dry
// run saves nothing.
const runs: AiRunRecord[] = [];
const deps = {
  ...createProcessingDeps(config, supabase),
  recordAiRun: (run: AiRunRecord) => {
    runs.push(run);
    return Promise.resolve();
  },
};

const found = await supabase
  .from("captures")
  .select("*")
  .eq("id", captureId)
  .maybeSingle();
if (found.error !== null) {
  console.error(`Could not load the capture: ${found.error.message}`);
  process.exit(1);
}
if (found.data === null) {
  console.error(`No capture with id ${captureId}.`);
  process.exit(1);
}

const outcome = await analyzeCapture(deps, found.data);

const totalCostUsd = runs.reduce((sum, run) => sum + (run.costUsd ?? 0), 0);
console.log(
  JSON.stringify(
    {
      summary: outcome.checked.summary,
      attention: outcome.checked.attention,
      changes: outcome.checked.changes,
      client_update: outcome.checked.clientUpdate,
      transcript: outcome.transcript,
      runs: runs.map((run) => ({
        kind: run.kind,
        model: run.model,
        input_tokens: run.inputTokens,
        output_tokens: run.outputTokens,
        audio_seconds: run.audioSeconds,
        duration_ms: run.durationMs,
        cost_usd: run.costUsd,
        error: run.error,
      })),
      total_cost_usd: totalCostUsd,
    },
    null,
    2,
  ),
);
