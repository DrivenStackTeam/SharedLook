// Step 1: claiming. The claim_capture function is one atomic UPDATE, so of
// two racing workers (the submit trigger and the retry loop) only one gets
// the row back. Only a claimed capture is processed.

import type { CaptureRow, ProcessingDeps } from "./deps";

export async function claim(
  deps: Pick<ProcessingDeps, "supabase">,
  captureId: string,
): Promise<CaptureRow | null> {
  const claimed = await deps.supabase.rpc("claim_capture", {
    p_capture_id: captureId,
  });
  if (claimed.error !== null) {
    throw new Error(`could not claim the capture: ${claimed.error.message}`);
  }
  return claimed.data[0] ?? null;
}
