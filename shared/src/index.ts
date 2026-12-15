import { z } from "zod";

// Example schema. Real schemas (captures, proposed changes, ...) arrive with
// their features. The api bundles this package, and the web imports it as
// TypeScript source, so anything exported here is usable in both.
export const healthResponseSchema = z.object({
  ok: z.literal(true),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

// ---------------------------------------------------------------------------
// New job form

// Accepts the common US ways of writing a phone number: 555-123-4567,
// (555) 123-4567, 555.123.4567, 5551234567, +1 555 123 4567.
const US_PHONE =
  /^(?:\+1[ .-]?)?(?:\(\d{3}\)[ .-]?|\d{3}[ .-]?)\d{3}[ .-]?\d{4}$/;

// Today as YYYY-MM-DD in the user's own timezone. Never toISOString() here:
// that is UTC, which is already tomorrow during a US evening.
export function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${String(now.getFullYear())}-${month}-${day}`;
}

// A phone number that passed US_PHONE, rewritten as E.164 (+15551234567).
// Phone numbers are stored in this form only.
export function normalizeUsPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  const local =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return `+1${local}`;
}

export const jobTaskSchema = z
  .string()
  .trim()
  .min(1, "Type a task or remove this line.")
  .max(120, "Keep each task under 120 characters.");

export const newJobSchema = z.object({
  name: z.string().trim().min(1, "Project name is required."),
  address: z.string().trim(),
  targetDate: z.iso
    .date("Pick a target date.")
    .refine(
      (date) => date >= todayIsoDate(),
      "Target date can't be in the past.",
    ),
  clientName: z.string().trim().min(1, "Client name is required."),
  clientPhone: z
    .string()
    .trim()
    .regex(US_PHONE, "Enter a US phone number, like (555) 123-4567."),
  clientEmail: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || z.email().safeParse(value).success,
      "That doesn't look like a valid email address.",
    ),
  tasks: z
    .array(jobTaskSchema)
    .max(30, "A project can start with at most 30 tasks."),
});

export type NewJob = z.infer<typeof newJobSchema>;

// ---------------------------------------------------------------------------
// Add teammate (POST /teammates)

// Owners are created through company onboarding, never through this endpoint,
// so "owner" is deliberately not an option here.
export const newTeammateSchema = z.object({
  organizationId: z.uuid("Something went wrong — reload and try again."),
  fullName: z.string().trim().min(1, "Full name is required."),
  email: z
    .string()
    .trim()
    .min(1, "Email is required.")
    .refine(
      (value) => z.email().safeParse(value).success,
      "That doesn't look like a valid email address.",
    ),
  role: z.enum(["office", "crew"], "Pick a role."),
});

export type NewTeammate = z.infer<typeof newTeammateSchema>;

// The 201 body. The temporary password exists only in this one response:
// it is never stored or logged on our side.
export const teammateCreatedSchema = z.object({
  email: z.string(),
  temporaryPassword: z.string(),
});

export type TeammateCreated = z.infer<typeof teammateCreatedSchema>;

// ---------------------------------------------------------------------------
// Capture submit (POST /captures/:id/submit)

// The corrected transcript from the preview box. The API is the authority:
// it saves the text only when the capture really has a recording, and never
// an empty string. 5,000 characters is roomy for a 3-minute voice note.
export const submitCaptureBodySchema = z.object({
  transcript: z
    .string()
    .trim()
    .max(5000, "The transcript is too long — shorten it and send again.")
    .optional(),
});

export type SubmitCaptureBody = z.infer<typeof submitCaptureBodySchema>;

// ---------------------------------------------------------------------------
// Homeowner page (GET/POST /public/c/:token)

// What the homeowner types into the reply box. The API is the authority; the
// web form reuses it for a friendly early error.
export const clientMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "Type a message first.")
    .max(1000, "Keep your message under 1,000 characters."),
});

export type ClientMessage = z.infer<typeof clientMessageSchema>;

// Everything the homeowner page can ever receive. The API builds this in one
// function, toClientView(), and a test fails if a response ever carries a key
// that isn't here. No expenses, money, captures, transcripts, proposed
// changes, staff names or ids, task names, or the client's own contact
// details — a forwarded link must expose none of them.
export type ClientViewUpdate = {
  body: string;
  publishedAt: string;
  photos: string[]; // signed URLs, valid one hour
};

export type ClientViewMessage = {
  body: string;
  createdAt: string;
};

export type ClientView = {
  companyName: string;
  jobName: string;
  targetDate: string | null;
  progress: { done: number; total: number };
  updates: ClientViewUpdate[]; // newest first
  messages: ClientViewMessage[]; // oldest first
};

// ---------------------------------------------------------------------------
// Ask.ai (POST /ask)

// One earlier turn of the Ask conversation. The web keeps history in memory
// only (gone on reload) and sends at most the last 6 turns back.
export const askTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().trim().min(1).max(2000),
});

export const askBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, "Type a question first.")
    .max(1000, "Keep your question under 1,000 characters."),
  history: z.array(askTurnSchema).max(6).optional(),
});

export type AskBody = z.infer<typeof askBodySchema>;

// The structured answer Claude returns and the API passes through. Ids are
// plain strings on purpose: the API drops any id the lookups didn't actually
// return, so stricter validation here would be redundant (the organize rule).
export const askSourceSchema = z.object({
  kind: z.enum(["project", "task", "update", "expense", "message"]),
  id: z.string(),
  project_id: z.string(),
  label: z.string().nullable(),
  date: z.string().nullable(),
});

export const askPhotoSchema = z.object({
  url: z.string(),
  project_id: z.string(),
  date: z.string().nullable(),
});

export const askAnswerSchema = z.object({
  answer: z.string(),
  sources: z.array(askSourceSchema),
  photos: z.array(askPhotoSchema),
  needs_project: z.boolean(),
});

export type AskSource = z.infer<typeof askSourceSchema>;
export type AskPhoto = z.infer<typeof askPhotoSchema>;
export type AskAnswer = z.infer<typeof askAnswerSchema>;

export {
  organizedChangeSchema,
  organizeResultSchema,
  type OrganizedChange,
  type OrganizeResult,
} from "./organize";

export { CONTAINS_MONEY } from "./money";

// Generated from the live schema by `npm run db:types` at the repo root.
export type * from "./database.types";
