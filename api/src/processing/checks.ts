// Step 6: the checks code runs on Claude's output, never trusting it.
// Everything here is a pure function — no clients, no I/O — so the rules
// are directly unit-testable.

import { CONTAINS_MONEY, type Json, type OrganizeResult } from "@sharedlook/shared";

export type ProposedChangeType =
  | "task_status"
  | "new_task"
  | "due_date_change"
  | "target_date_change"
  | "expense"
  | "client_update";

// The tier is set here from the type, never by the AI (docs/PLAN.md §6).
// 2 = needs the owner's OK, 3 = goes to the client, 4 = money.
export function tierForType(type: ProposedChangeType): 2 | 3 | 4 {
  switch (type) {
    case "task_status":
    case "new_task":
    case "due_date_change":
    case "target_date_change":
      return 2;
    case "client_update":
      return 3;
    case "expense":
      return 4;
  }
}

// Claude is told to copy task ids exactly; any id that isn't on this job is
// dropped here anyway.
export function dropUnknownTaskIds(
  result: OrganizeResult,
  jobTaskIds: ReadonlySet<string>,
): OrganizeResult {
  return {
    ...result,
    changes: result.changes.filter((change) =>
      change.type === "task_status" || change.type === "due_date_change"
        ? jobTaskIds.has(change.task_id)
        : true,
    ),
  };
}

// An internal capture never produces a client draft, whatever Claude wrote.
export function dropClientUpdateForInternal(
  result: OrganizeResult,
  audience: string,
): OrganizeResult {
  if (audience === "client") return result;
  return { ...result, client_update: null };
}

// A currency amount in homeowner text: flagged for the owner, never silently
// changed. The pattern lives in shared/ so web's live warning matches.
export function moneyFlags(clientUpdate: string | null): string[] {
  return clientUpdate !== null && CONTAINS_MONEY.test(clientUpdate)
    ? ["contains_money"]
    : [];
}

// One proposed_changes row, minus what only save() knows (before values,
// the client photo paths).
export interface CheckedChange {
  tier: 2 | 3 | 4;
  type: ProposedChangeType;
  targetId: string | null;
  after: Json;
  reason: string;
  flags: string[];
}

export interface CheckedOutput {
  summary: string;
  // The heads-up sentence, stored on the capture like the summary. It never
  // becomes a proposed change and never reaches activity or the client.
  attention: string | null;
  // Everything except client_update, which carries its photos and is
  // assembled in save().
  changes: CheckedChange[];
  clientUpdate: { text: string; flags: string[] } | null;
}

export function applyChecks(
  result: OrganizeResult,
  job: { taskIds: ReadonlySet<string>; audience: string },
): CheckedOutput {
  const cleaned = dropClientUpdateForInternal(
    dropUnknownTaskIds(result, job.taskIds),
    job.audience,
  );

  const changes = cleaned.changes.map((change): CheckedChange => {
    switch (change.type) {
      case "task_status":
        return {
          tier: tierForType(change.type),
          type: change.type,
          targetId: change.task_id,
          after: { status: change.new_status },
          reason: change.reason,
          flags: [],
        };
      case "new_task":
        return {
          tier: tierForType(change.type),
          type: change.type,
          targetId: null,
          after: { title: change.title, due_date: change.due_date },
          reason: change.reason,
          flags: [],
        };
      case "due_date_change":
        return {
          tier: tierForType(change.type),
          type: change.type,
          targetId: change.task_id,
          after: { due_date: change.new_due_date },
          reason: change.reason,
          flags: [],
        };
      case "target_date_change":
        return {
          tier: tierForType(change.type),
          type: change.type,
          targetId: null,
          after: { target_date: change.new_target_date },
          reason: change.reason,
          flags: [],
        };
      case "expense":
        return {
          tier: tierForType(change.type),
          type: change.type,
          targetId: null,
          after: {
            supplier: change.supplier,
            amount_cents: change.amount_cents,
            currency: change.currency,
            spent_on: change.spent_on,
          },
          reason: change.reason,
          flags: [],
        };
    }
  });

  return {
    summary: cleaned.summary,
    attention: cleaned.attention,
    changes,
    clientUpdate:
      cleaned.client_update === null
        ? null
        : {
            text: cleaned.client_update,
            flags: moneyFlags(cleaned.client_update),
          },
  };
}
