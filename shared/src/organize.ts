import { z } from "zod";

// What Claude returns for one processed capture. The same schema builds the
// structured-output format for the API call AND validates the response in
// code afterwards — the model's output is never trusted on its own.
//
// Kept to JSON-Schema-friendly shapes (objects, enums, literals, nullable,
// arrays) so it converts cleanly for output_config.format.

// One ISO calendar date, e.g. 2026-12-04. The prompt tells Claude to resolve
// words like "Friday" against today's date in the capture's timezone.
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// "reason" quotes the words (or names the receipt) the change came from,
// so the owner sees why it was suggested.
export const organizedChangeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("task_status"),
    // Checked against the job's real task ids in code; unknown ids are dropped.
    task_id: z.string(),
    new_status: z.enum(["todo", "in_progress", "blocked", "done"]),
    reason: z.string(),
  }),
  z.object({
    type: z.literal("new_task"),
    title: z.string(),
    // null when the words give no date
    due_date: isoDate.nullable(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal("due_date_change"),
    task_id: z.string(),
    new_due_date: isoDate,
    reason: z.string(),
  }),
  z.object({
    type: z.literal("target_date_change"),
    new_target_date: isoDate,
    reason: z.string(),
  }),
  z.object({
    type: z.literal("expense"),
    supplier: z.string(),
    // $428.00 => 42800
    amount_cents: z.int().min(0),
    // 3-letter code, e.g. USD
    currency: z.string(),
    spent_on: isoDate,
    reason: z.string(),
  }),
]);

export const organizeResultSchema = z.object({
  // 1-2 sentences for the owner; saved on the capture (tier 1).
  summary: z.string(),
  changes: z.array(organizedChangeSchema),
  // One short sentence when the update reports a problem no change above
  // captures (a cost overrun, a delay, damage...); otherwise null. Owner and
  // office only — never shown to the client, never a proposed change.
  attention: z.string().nullable(),
  // null for internal captures or when there is nothing a homeowner
  // should hear about.
  client_update: z.string().nullable(),
});

export type OrganizedChange = z.infer<typeof organizedChangeSchema>;
export type OrganizeResult = z.infer<typeof organizeResultSchema>;
