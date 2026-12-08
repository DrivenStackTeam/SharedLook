// Step 7: saving what a successful run produced. The heavy lifting is one
// Postgres function (save_capture_results) so it is atomic and repeatable:
// a retry replaces the pending changes an earlier attempt left, never
// doubling them. This file builds the rows and the before values.

import type { Json } from "@sharedlook/shared";

import type { CheckedChange, CheckedOutput } from "./checks";
import type { JobContext } from "./context";
import type { CaptureRow, ProcessingDeps } from "./deps";

export async function save(
  deps: Pick<ProcessingDeps, "supabase">,
  args: {
    capture: CaptureRow;
    checked: CheckedOutput;
    context: JobContext;
    transcript: string | null;
    photoPaths: string[];
  },
): Promise<void> {
  const { capture, checked, context, transcript, photoPaths } = args;

  const taskById = new Map(context.openTasks.map((task) => [task.id, task]));
  const beforeFor = (change: CheckedChange): Json => {
    switch (change.type) {
      case "task_status": {
        const task =
          change.targetId === null ? undefined : taskById.get(change.targetId);
        return task === undefined ? null : { status: task.status };
      }
      case "due_date_change": {
        const task =
          change.targetId === null ? undefined : taskById.get(change.targetId);
        return task === undefined ? null : { due_date: task.due_date };
      }
      case "target_date_change":
        return { target_date: context.targetDate };
      default:
        return null;
    }
  };

  const rows: Json[] = checked.changes.map((change) => ({
    tier: change.tier,
    type: change.type,
    target_id: change.targetId,
    before: beforeFor(change),
    after: change.after,
    reason: change.reason,
    flags: change.flags,
  }));
  if (checked.clientUpdate !== null) {
    rows.push({
      tier: 3,
      type: "client_update",
      target_id: null,
      before: null,
      // Photo paths only — the receipt never reaches the homeowner.
      after: { text: checked.clientUpdate.text, photo_paths: photoPaths },
      reason: null,
      flags: checked.clientUpdate.flags,
    });
  }

  const name = await authorName(deps, capture);
  const saved = await deps.supabase.rpc("save_capture_results", {
    p_capture_id: capture.id,
    // string | null at runtime: the function keeps the stored transcript
    // when this is null (coalesce). The generated type is just stricter.
    p_transcript: transcript as string,
    p_summary: checked.summary,
    // No capture content in here: crew read all team activity, but never
    // the summary, the transcript or the proposed changes.
    p_activity_summary: `${name}'s update is ready for review`,
    p_changes: rows,
    // string | null at runtime too: null clears a previous heads-up.
    p_attention: checked.attention as string,
  });
  if (saved.error !== null) {
    throw new Error(`could not save the results: ${saved.error.message}`);
  }
}

async function authorName(
  deps: Pick<ProcessingDeps, "supabase">,
  capture: CaptureRow,
): Promise<string> {
  if (capture.author_id === null) return "A teammate";
  const membership = await deps.supabase
    .from("memberships")
    .select("full_name")
    .eq("organization_id", capture.organization_id)
    .eq("user_id", capture.author_id)
    .maybeSingle();
  return membership.data?.full_name ?? "A teammate";
}
