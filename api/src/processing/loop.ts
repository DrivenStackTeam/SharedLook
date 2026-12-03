// Step 9: the retry loop. Runs once at start-up and then every 30 seconds,
// picking up captures whose submit-time processing never ran (a restart),
// failed ones that may retry, and ones stuck in 'processing'. The next tick
// is scheduled only after the current one finishes, so the loop can never
// overlap itself. Only index.ts starts it — never tests.
//
// The same tick also sweeps abandoned drafts (decided 2 Dec after the
// Phase 3 failure drill): a submit that failed and never got its "Try again"
// leaves an invisible draft row and its uploaded files behind, and nothing
// can delete them from the browser (no delete grants, by design).

import type { ProcessingDeps } from "./deps";
import { processCapture } from "./process-capture";

// The same three branches as claim_capture's WHERE (see the processing
// migration): the select only finds candidates — the atomic claim decides.
export function claimableOrFilter(now: Date): string {
  const twoMinutesAgo = new Date(now.getTime() - 2 * 60_000).toISOString();
  const fiveMinutesAgo = new Date(now.getTime() - 5 * 60_000).toISOString();
  return [
    "status.eq.pending",
    `and(status.eq.failed,attempts.lt.3,processing_started_at.lt.${twoMinutesAgo})`,
    `and(status.eq.processing,attempts.lt.5,processing_started_at.lt.${fiveMinutesAgo})`,
  ].join(",");
}

const SWEEP_DRAFTS_AFTER_DAYS = 7;

export async function sweepAbandonedDrafts(
  deps: Pick<ProcessingDeps, "supabase">,
): Promise<void> {
  const cutoff = new Date(
    Date.now() - SWEEP_DRAFTS_AFTER_DAYS * 24 * 60 * 60_000,
  ).toISOString();
  const stale = await deps.supabase
    .from("captures")
    .select("id, organization_id, project_id")
    .eq("status", "draft")
    .lt("created_at", cutoff)
    .limit(20);
  if (stale.error !== null) {
    throw new Error(`could not list abandoned drafts: ${stale.error.message}`);
  }

  for (const row of stale.data) {
    // Files first: deleting the row first would orphan them for good. The
    // folder listing also catches a file whose capture_media insert never
    // ran (the page died between the upload and the insert).
    const folder = `${row.organization_id}/${row.project_id}/${row.id}`;
    const files = await deps.supabase.storage.from("captures").list(folder);
    if (files.error !== null) {
      throw new Error(`could not list a draft's files: ${files.error.message}`);
    }
    if (files.data.length > 0) {
      const removed = await deps.supabase.storage
        .from("captures")
        .remove(files.data.map((file) => `${folder}/${file.name}`));
      if (removed.error !== null) {
        throw new Error(`could not delete a draft's files: ${removed.error.message}`);
      }
    }
    // The status check guards the tiny race where it was just submitted;
    // capture_media rows go with the capture (on delete cascade).
    const deleted = await deps.supabase
      .from("captures")
      .delete()
      .eq("id", row.id)
      .eq("status", "draft");
    if (deleted.error !== null) {
      throw new Error(`could not delete an abandoned draft: ${deleted.error.message}`);
    }
  }
}

export function startProcessingLoop(
  deps: ProcessingDeps,
  intervalMs = 30_000,
): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function tick(): Promise<void> {
    try {
      const found = await deps.supabase
        .from("captures")
        .select("id")
        .or(claimableOrFilter(new Date()))
        .order("submitted_at", { ascending: true })
        .limit(10);
      if (found.error !== null) throw new Error(found.error.message);
      for (const row of found.data) {
        if (stopped) return;
        // One at a time: a tick is in no hurry, and this keeps at most one
        // Claude call in flight.
        await processCapture(deps, row.id);
      }
    } catch (err) {
      console.error(
        "processing loop:",
        err instanceof Error ? err.message : String(err),
      );
    }
    try {
      if (!stopped) await sweepAbandonedDrafts(deps);
    } catch (err) {
      console.error(
        "draft sweep:",
        err instanceof Error ? err.message : String(err),
      );
    }
    if (!stopped) {
      timer = setTimeout(() => void tick(), intervalMs);
    }
  }

  void tick();
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}
