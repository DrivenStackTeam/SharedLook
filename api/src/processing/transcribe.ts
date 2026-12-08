// Step 2: voice to text. Behind this one function so the provider can be
// swapped. Claude can't take audio, so the voice note goes to OpenAI first;
// the job's name and task titles ride along as a hint for trade words.

import path from "node:path";
import { toFile } from "openai";

import type { JobContext } from "./context";
import type { AiRunRecord, CaptureRow, ProcessingDeps } from "./deps";

// The hint that rides along with the audio: the job's name and task titles
// nudge the model toward trade words it would otherwise mishear. Shared by
// processing and the preview endpoint so both transcribe the same way.
export function transcriptionHint(
  context: Pick<JobContext, "jobName" | "openTasks">,
): string {
  const taskTitles = context.openTasks.map((task) => task.title).join(", ");
  return `Job: ${context.jobName}. Tasks: ${taskTitles}`;
}

export async function transcribe(
  deps: Pick<ProcessingDeps, "supabase" | "openai" | "config" | "recordAiRun">,
  capture: Pick<CaptureRow, "id" | "organization_id" | "transcript">,
  contextPrompt: string,
): Promise<string | null> {
  // A retry reuses the transcript an earlier attempt already paid for.
  if (capture.transcript !== null && capture.transcript.trim() !== "") {
    return capture.transcript;
  }

  const audio = await deps.supabase
    .from("capture_media")
    .select("storage_path, mime_type, duration_seconds")
    .eq("capture_id", capture.id)
    .eq("kind", "audio")
    .maybeSingle();
  if (audio.error !== null) {
    throw new Error(`could not look up the audio file: ${audio.error.message}`);
  }
  // A typed-note capture: nothing to transcribe, no run to record.
  if (audio.data === null) return null;

  const seconds = audio.data.duration_seconds;
  const run: AiRunRecord = {
    organizationId: capture.organization_id,
    captureId: capture.id,
    kind: "transcribe",
    model: deps.config.transcribeModel,
    promptVersion: null,
    inputTokens: null,
    outputTokens: null,
    audioSeconds: seconds,
    costUsd: null,
    durationMs: 0,
    rawOutput: null,
    error: null,
  };

  if (deps.openai === null) {
    run.error = "OPENAI_API_KEY not set — audio skipped";
    await deps.recordAiRun(run);
    return null;
  }

  const started = Date.now();
  try {
    const file = await deps.supabase.storage
      .from("captures")
      .download(audio.data.storage_path);
    if (file.error !== null || file.data === null) {
      throw new Error(
        `could not download the audio file: ${file.error?.message ?? "no data"}`,
      );
    }
    const buffer = Buffer.from(await file.data.arrayBuffer());
    const result = await deps.openai.audio.transcriptions.create({
      // The real file name matters: OpenAI detects the format from the
      // extension (.m4a from iPhones, .webm from Android browsers).
      file: await toFile(buffer, path.basename(audio.data.storage_path), {
        type: audio.data.mime_type ?? undefined,
      }),
      model: deps.config.transcribeModel,
      prompt: contextPrompt,
    });
    run.durationMs = Date.now() - started;
    run.costUsd =
      seconds === null
        ? null
        : (seconds / 60) * deps.config.transcribeUsdPerMinute;
    await deps.recordAiRun(run);
    return result.text;
  } catch (err) {
    run.durationMs = Date.now() - started;
    // Only the message — never audio bytes or the key.
    run.error = err instanceof Error ? err.message : String(err);
    await deps.recordAiRun(run);
    throw err;
  }
}
