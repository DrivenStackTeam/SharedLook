// The six read-only lookups Ask.ai gives Claude. Every query runs on the
// caller's own user-scoped client, so Row Level Security decides what each
// person sees: a table the caller can't read simply returns empty results,
// never an error. Nothing here writes, and nothing here logs row data.

import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import type { UserClient } from "../supabase";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// How long a photo link from an answer stays valid. Short on purpose: these
// URLs end up in chat bubbles, not saved pages.
const PHOTO_URL_TTL_SECONDS = 600;

// Roughly how much JSON one tool result may put into the model's context.
const MAX_RESULT_CHARS = 4000;

// ---------------------------------------------------------------------------
// Small pure helpers (unit-tested in tools.test.ts)

// Escapes a user's words for use inside an ilike pattern. Never build .or()
// filter strings from user or model text — these queries go one column at a
// time instead, and only the pattern itself is escaped.
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

// Serializes a tool payload, shrinking its arrays until it fits. The arrays
// are already capped at the query, so one or two halvings is the worst case.
export function compactJson(
  payload: unknown,
  maxChars = MAX_RESULT_CHARS,
): string {
  let current = payload;
  for (let round = 0; round < 8; round++) {
    const text = JSON.stringify(current) ?? "null";
    if (text.length <= maxChars) return text;
    current = halveArrays(current);
  }
  return JSON.stringify({ note: "This result was too large to show." });
}

function halveArrays(value: unknown): unknown {
  if (Array.isArray(value)) {
    const kept = value.slice(0, Math.max(1, Math.floor(value.length / 2)));
    return kept.map(halveArrays);
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, halveArrays(entry)]),
    );
  }
  return value;
}

// Collects every record id (and photo URL) a tool returned, so the final
// answer's sources can be checked against what was actually looked up.
const ID_KEYS = new Set(["id", "project_id", "capture_id", "url"]);

export function collectIds(payload: unknown, into: Set<string>): void {
  if (Array.isArray(payload)) {
    for (const entry of payload) collectIds(entry, into);
    return;
  }
  if (typeof payload === "object" && payload !== null) {
    for (const [key, value] of Object.entries(payload)) {
      if (ID_KEYS.has(key) && typeof value === "string" && value !== "") {
        into.add(value);
      }
      collectIds(value, into);
    }
  }
}

// A short piece of the matched text around the first query word, so the
// model can quote what was actually said (the paint brand lives in the
// transcript, not the summary).
export function findExcerpt(
  texts: (string | null)[],
  query: string,
  radius = 150,
): string {
  const word = (query.trim().split(/\s+/)[0] ?? "").toLowerCase();
  const nonEmpty = texts.filter(
    (text): text is string => text !== null && text.trim() !== "",
  );
  if (word !== "") {
    for (const text of nonEmpty) {
      const at = text.toLowerCase().indexOf(word);
      if (at >= 0) {
        return text.slice(Math.max(0, at - radius), at + radius);
      }
    }
  }
  return (nonEmpty[0] ?? "").slice(0, 2 * radius);
}

function dateOnly(timestamp: string): string {
  return timestamp.slice(0, 10);
}

function normalizeUuid(value: string | undefined): string | undefined {
  // A non-uuid id can't exist; querying with it would make Postgres refuse
  // the cast and turn into an opaque error instead of an empty result.
  return value !== undefined && UUID_PATTERN.test(value) ? value : undefined;
}

function normalizeDate(value: string | undefined): string | undefined {
  return value !== undefined && ISO_DATE_PATTERN.test(value)
    ? value
    : undefined;
}

// The day after an ISO date, so "to" can be an inclusive bound on a
// timestamptz column (lt next day covers the whole day named).
function nextDayIso(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Tool inputs. Strict tool use already enforces these shapes; the zod
// mirrors re-check in code so a fake or future client can't skip it.

const listProjectsInput = z.object({
  status: z.enum(["active", "completed", "archived"]).optional(),
});
const getProjectInput = z.object({ project_id: z.string() });
const searchUpdatesInput = z.object({
  query: z.string(),
  project_id: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
const listExpensesInput = z.object({ project_id: z.string().optional() });
const listClientMessagesInput = z.object({ project_id: z.string() });
const listPhotosInput = z.object({
  project_id: z.string(),
  from: z.string().optional(),
  to: z.string().optional(),
});

// ---------------------------------------------------------------------------
// The lookups

async function listProjects(
  db: UserClient,
  input: z.infer<typeof listProjectsInput>,
): Promise<unknown> {
  let query = db
    .from("projects")
    .select("id, name, address, client_name, status, target_date, created_at");
  if (input.status !== undefined) query = query.eq("status", input.status);
  const result = await query
    .order("created_at", { ascending: false })
    .limit(20);
  if (result.error !== null) return { projects: [] };
  return {
    projects: result.data.map((row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      client_name: row.client_name,
      status: row.status,
      target_date: row.target_date,
      created: dateOnly(row.created_at),
    })),
  };
}

async function getProject(
  db: UserClient,
  input: z.infer<typeof getProjectInput>,
): Promise<unknown> {
  const projectId = normalizeUuid(input.project_id);
  if (projectId === undefined) return { project: null };

  const project = await db
    .from("projects")
    .select("id, name, address, client_name, status, target_date, created_at")
    .eq("id", projectId)
    .maybeSingle();
  if (project.error !== null || project.data === null) {
    // Missing and not-visible look the same, like everywhere else.
    return { project: null };
  }

  const tasks = await db
    .from("tasks")
    .select("id, title, status, due_date, position")
    .eq("project_id", projectId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(40);
  const activity = await db
    .from("activity")
    .select("id, type, summary, visibility, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(10);

  return {
    project: {
      id: project.data.id,
      name: project.data.name,
      address: project.data.address,
      client_name: project.data.client_name,
      status: project.data.status,
      target_date: project.data.target_date,
    },
    tasks:
      tasks.error !== null
        ? []
        : tasks.data.map((task) => ({
            id: task.id,
            title: task.title,
            status: task.status,
            due_date: task.due_date,
          })),
    recent_activity:
      activity.error !== null
        ? []
        : activity.data.map((entry) => ({
            id: entry.id,
            type: entry.type,
            summary: entry.summary,
            date: dateOnly(entry.created_at),
          })),
  };
}

const CAPTURE_SEARCH_COLUMNS =
  "id, project_id, author_id, audience, status, summary, note_text, transcript, submitted_at, created_at";

type CaptureSearchRow = {
  id: string;
  project_id: string;
  author_id: string | null;
  audience: string;
  status: string;
  summary: string | null;
  note_text: string | null;
  transcript: string | null;
  submitted_at: string | null;
  created_at: string;
};

const SEARCH_COLUMNS = ["transcript", "note_text", "summary"] as const;

async function searchUpdates(
  db: UserClient,
  input: z.infer<typeof searchUpdatesInput>,
): Promise<unknown> {
  const cleaned = input.query.trim().slice(0, 200);
  if (cleaned === "") return { updates: [] };
  const projectId = normalizeUuid(input.project_id);
  const from = normalizeDate(input.from);
  const to = normalizeDate(input.to);

  // A fresh builder per request: supabase-js builders are mutable.
  const base = () => {
    let query = db
      .from("captures")
      .select(CAPTURE_SEARCH_COLUMNS)
      .neq("status", "draft");
    if (projectId !== undefined) query = query.eq("project_id", projectId);
    if (from !== undefined) query = query.gte("created_at", from);
    if (to !== undefined) query = query.lt("created_at", nextDayIso(to));
    return query;
  };
  const finish = (rows: PromiseLike<{ data: unknown; error: unknown }>[]) =>
    Promise.all(rows);

  // One request per text column — full-text first, ilike when nothing hits.
  // Unindexed is fine at this data size.
  let results = await finish(
    SEARCH_COLUMNS.map((column) =>
      base()
        .textSearch(column, cleaned, { type: "websearch", config: "english" })
        .order("created_at", { ascending: false })
        .limit(10),
    ),
  );
  let rows = mergeCaptureRows(results);
  if (rows.length === 0) {
    const pattern = `%${escapeLike(cleaned)}%`;
    results = await finish(
      SEARCH_COLUMNS.map((column) =>
        base()
          .ilike(column, pattern)
          .order("created_at", { ascending: false })
          .limit(10),
      ),
    );
    rows = mergeCaptureRows(results);
  }
  if (rows.length === 0) return { updates: [] };

  // Author names in one batch. Memberships are readable by every member, and
  // RLS has already limited the rows to the caller's own organization.
  const authorIds = [
    ...new Set(
      rows
        .map((row) => row.author_id)
        .filter((id): id is string => id !== null),
    ),
  ];
  const names = new Map<string, string>();
  if (authorIds.length > 0) {
    const members = await db
      .from("memberships")
      .select("user_id, full_name")
      .in("user_id", authorIds);
    if (members.error === null) {
      for (const member of members.data) {
        names.set(member.user_id, member.full_name ?? "A teammate");
      }
    }
  }

  return {
    updates: rows.map((row) => ({
      id: row.id,
      project_id: row.project_id,
      date: dateOnly(row.submitted_at ?? row.created_at),
      author:
        row.author_id === null
          ? "A teammate"
          : (names.get(row.author_id) ?? "A teammate"),
      audience: row.audience,
      summary: row.summary,
      excerpt: findExcerpt([row.note_text, row.transcript], cleaned),
    })),
  };
}

function mergeCaptureRows(
  results: { data: unknown; error: unknown }[],
): CaptureSearchRow[] {
  const byId = new Map<string, CaptureSearchRow>();
  for (const result of results) {
    if (result.error !== null || !Array.isArray(result.data)) continue;
    for (const row of result.data as CaptureSearchRow[]) byId.set(row.id, row);
  }
  return [...byId.values()]
    .sort((a, b) =>
      (b.submitted_at ?? b.created_at).localeCompare(
        a.submitted_at ?? a.created_at,
      ),
    )
    .slice(0, 10);
}

async function listExpenses(
  db: UserClient,
  input: z.infer<typeof listExpensesInput>,
): Promise<unknown> {
  const projectId = normalizeUuid(input.project_id);
  let query = db
    .from("expenses")
    .select(
      "id, project_id, supplier, amount_cents, currency, spent_on, created_at",
    );
  if (projectId !== undefined) query = query.eq("project_id", projectId);
  const result = await query
    .order("created_at", { ascending: false })
    .limit(20);
  if (result.error !== null) return { expenses: [], total_cents: 0 };
  // Only accepted expenses exist as rows (there is no status column);
  // pending ones are still proposed changes, which Ask doesn't read.
  return {
    expenses: result.data.map((row) => ({
      id: row.id,
      project_id: row.project_id,
      supplier: row.supplier,
      amount_cents: row.amount_cents,
      currency: row.currency,
      date: row.spent_on ?? dateOnly(row.created_at),
    })),
    total_cents: result.data.reduce((sum, row) => sum + row.amount_cents, 0),
  };
}

async function listClientMessages(
  db: UserClient,
  input: z.infer<typeof listClientMessagesInput>,
): Promise<unknown> {
  const projectId = normalizeUuid(input.project_id);
  if (projectId === undefined) {
    return { homeowner_messages: [], published_updates: [] };
  }
  const messages = await db
    .from("client_messages")
    .select("id, project_id, body, created_at, read_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(10);
  const updates = await db
    .from("client_updates")
    .select("id, project_id, body, published_at")
    .eq("project_id", projectId)
    .order("published_at", { ascending: false })
    .limit(5);
  return {
    homeowner_messages:
      messages.error !== null
        ? []
        : messages.data.map((row) => ({
            id: row.id,
            project_id: row.project_id,
            body: row.body.slice(0, 300),
            date: dateOnly(row.created_at),
            unread: row.read_at === null,
          })),
    published_updates:
      updates.error !== null
        ? []
        : updates.data.map((row) => ({
            id: row.id,
            project_id: row.project_id,
            body: row.body.slice(0, 300),
            date: dateOnly(row.published_at),
          })),
  };
}

async function listPhotos(
  db: UserClient,
  input: z.infer<typeof listPhotosInput>,
): Promise<unknown> {
  const projectId = normalizeUuid(input.project_id);
  if (projectId === undefined) return { photos: [] };
  const from = normalizeDate(input.from);
  const to = normalizeDate(input.to);

  let captureQuery = db
    .from("captures")
    .select("id, project_id, submitted_at, created_at")
    .eq("project_id", projectId)
    .neq("status", "draft");
  if (from !== undefined) captureQuery = captureQuery.gte("created_at", from);
  if (to !== undefined) {
    captureQuery = captureQuery.lt("created_at", nextDayIso(to));
  }
  const captures = await captureQuery
    .order("created_at", { ascending: false })
    .limit(15);
  if (captures.error !== null || captures.data.length === 0) {
    return { photos: [] };
  }
  const capturesById = new Map(captures.data.map((row) => [row.id, row]));

  const media = await db
    .from("capture_media")
    .select("capture_id, storage_path, created_at")
    .in("capture_id", [...capturesById.keys()])
    .eq("kind", "photo")
    .order("created_at", { ascending: false })
    .limit(12);
  if (media.error !== null || media.data.length === 0) return { photos: [] };

  // Signed on the caller's own client, so storage RLS decides what they may
  // see. Short-lived: these links live in a chat bubble, nowhere else.
  const signed = await db.storage
    .from("captures")
    .createSignedUrls(
      media.data.map((row) => row.storage_path),
      PHOTO_URL_TTL_SECONDS,
    );
  if (signed.error !== null) return { photos: [] };
  const urlByPath = new Map<string, string>();
  for (const entry of signed.data) {
    if (
      entry.error === null &&
      entry.path !== null &&
      typeof entry.signedUrl === "string" &&
      entry.signedUrl !== ""
    ) {
      urlByPath.set(entry.path, entry.signedUrl);
    }
  }

  return {
    photos: media.data.flatMap((row) => {
      const url = urlByPath.get(row.storage_path);
      const capture = capturesById.get(row.capture_id);
      if (url === undefined || capture === undefined) return [];
      return [
        {
          url,
          project_id: capture.project_id,
          capture_id: row.capture_id,
          date: dateOnly(capture.submitted_at ?? capture.created_at),
        },
      ];
    }),
  };
}

// ---------------------------------------------------------------------------
// Tool definitions for the API, and the dispatcher the agent loop calls.

export const ASK_TOOLS: Anthropic.Tool[] = [
  {
    name: "list_projects",
    description:
      "List the company's projects, newest first (max 20), with name, status and target date. Optionally filter by status.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["active", "completed", "archived"],
          description: "Omit to list every project.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_project",
    description:
      "One project with its tasks (status and due dates), target date and recent activity.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        project_id: { type: "string", format: "uuid" },
      },
      required: ["project_id"],
      additionalProperties: false,
    },
  },
  {
    name: "search_updates",
    description:
      "Search the crew's field updates - voice note transcripts, typed notes and summaries. Plain words work best. Newest first, max 10, each with date, author and audience.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Plain words to search for." },
        project_id: {
          type: "string",
          format: "uuid",
          description: "Limit to one project. Omit to search all.",
        },
        from: {
          type: "string",
          format: "date",
          description: "Earliest day to include, YYYY-MM-DD.",
        },
        to: {
          type: "string",
          format: "date",
          description: "Latest day to include, YYYY-MM-DD.",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_expenses",
    description:
      "Recorded expenses, newest first (max 20), with supplier, amount in cents and date, plus a total. Empty for people without expense access.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        project_id: {
          type: "string",
          format: "uuid",
          description: "Limit to one project. Omit for all projects.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_client_messages",
    description:
      "One project's latest homeowner replies (every message is from the homeowner) and the updates published to them.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        project_id: { type: "string", format: "uuid" },
      },
      required: ["project_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_photos",
    description:
      "Photos from one project's field updates as short-lived URLs, newest first (max 12). Optionally limit to a date range.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        project_id: { type: "string", format: "uuid" },
        from: {
          type: "string",
          format: "date",
          description: "Earliest day to include, YYYY-MM-DD.",
        },
        to: {
          type: "string",
          format: "date",
          description: "Latest day to include, YYYY-MM-DD.",
        },
      },
      required: ["project_id"],
      additionalProperties: false,
    },
  },
];

export type AskToolResult =
  | { ok: true; payload: unknown }
  | { ok: false; message: string };

export async function runAskTool(
  db: UserClient,
  name: string,
  rawInput: unknown,
): Promise<AskToolResult> {
  switch (name) {
    case "list_projects": {
      const input = listProjectsInput.safeParse(rawInput);
      if (!input.success) return { ok: false, message: "Bad tool input." };
      return { ok: true, payload: await listProjects(db, input.data) };
    }
    case "get_project": {
      const input = getProjectInput.safeParse(rawInput);
      if (!input.success) return { ok: false, message: "Bad tool input." };
      return { ok: true, payload: await getProject(db, input.data) };
    }
    case "search_updates": {
      const input = searchUpdatesInput.safeParse(rawInput);
      if (!input.success) return { ok: false, message: "Bad tool input." };
      return { ok: true, payload: await searchUpdates(db, input.data) };
    }
    case "list_expenses": {
      const input = listExpensesInput.safeParse(rawInput);
      if (!input.success) return { ok: false, message: "Bad tool input." };
      return { ok: true, payload: await listExpenses(db, input.data) };
    }
    case "list_client_messages": {
      const input = listClientMessagesInput.safeParse(rawInput);
      if (!input.success) return { ok: false, message: "Bad tool input." };
      return { ok: true, payload: await listClientMessages(db, input.data) };
    }
    case "list_photos": {
      const input = listPhotosInput.safeParse(rawInput);
      if (!input.success) return { ok: false, message: "Bad tool input." };
      return { ok: true, payload: await listPhotos(db, input.data) };
    }
    default:
      return { ok: false, message: "Unknown tool." };
  }
}
