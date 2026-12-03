// The orchestrator: claim → analyze (steps 2-6) → save, and the failure
// path. analyzeCapture is shared verbatim with scripts/try-capture.ts, which
// runs it dry for prompt tuning.

import { applyChecks, type CheckedOutput } from "./checks";
import { claim } from "./claim";
import { loadContext, type JobContext } from "./context";
import type { CaptureRow, ProcessingDeps } from "./deps";
import { loadImages } from "./images";
import { organize } from "./organize";
import { save } from "./save";
import { transcribe } from "./transcribe";

// What the crew (and owner) see on a failed capture. The real reason lives
// in ai_runs.error, which only owner and office can read.
export const FRIENDLY_PROCESSING_ERROR =
  "We couldn't process this update — we'll retry shortly.";

export interface AnalyzeOutcome {
  checked: CheckedOutput;
  context: JobContext;
  transcript: string | null;
  photoPaths: string[];
}

export async function analyzeCapture(
  deps: ProcessingDeps,
  capture: CaptureRow,
  options: { onTranscript?: (transcript: string) => Promise<void> } = {},
): Promise<AnalyzeOutcome> {
  const context = await loadContext(deps, capture);

  const taskTitles = context.openTasks.map((task) => task.title).join(", ");
  const transcript = await transcribe(
    deps,
    capture,
    `Job: ${context.jobName}. Tasks: ${taskTitles}`,
  );
  if (
    transcript !== null &&
    transcript !== capture.transcript &&
    options.onTranscript !== undefined
  ) {
    await options.onTranscript(transcript);
  }

  const images = await loadImages(deps, capture.id);

  const output = await organize(deps, {
    captureId: capture.id,
    organizationId: capture.organization_id,
    transcript,
    note: capture.note_text,
    images,
    context,
  });

  const checked = applyChecks(output, {
    taskIds: new Set(context.openTasks.map((task) => task.id)),
    audience: context.audience,
  });

  return {
    checked,
    context,
    transcript,
    photoPaths: images
      .filter((image) => image.kind === "photo")
      .map((image) => image.storagePath),
  };
}

// Never throws: the submit endpoint and the loop both fire-and-forget it.
export async function processCapture(
  deps: ProcessingDeps,
  captureId: string,
): Promise<void> {
  let claimed = false;
  try {
    const capture = await claim(deps, captureId);
    if (capture === null) return;
    claimed = true;

    const outcome = await analyzeCapture(deps, capture, {
      onTranscript: async (transcript) => {
        // Saved right away, so a retry after a later failure reuses it
        // instead of paying for transcription again.
        const updated = await deps.supabase
          .from("captures")
          .update({ transcript })
          .eq("id", captureId);
        if (updated.error !== null) {
          console.error("could not save the transcript:", updated.error.message);
        }
      },
    });

    await save(deps, { capture, ...outcome });
  } catch (err) {
    // Only the message — never keys, transcript text or image data.
    console.error(
      `processing capture ${captureId} failed:`,
      err instanceof Error ? err.message : String(err),
    );
    if (claimed) {
      const failed = await deps.supabase
        .from("captures")
        .update({ status: "failed", last_error: FRIENDLY_PROCESSING_ERROR })
        .eq("id", captureId)
        .eq("status", "processing");
      if (failed.error !== null) {
        console.error(
          "could not mark the capture failed:",
          failed.error.message,
        );
      }
    }
  }
}
