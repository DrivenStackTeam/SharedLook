// Step 4: the context Claude gets alongside the words and images — the job,
// its open tasks with their real ids, the audience, and today's date where
// the phone was ("Friday" means nothing without it).

import type { CaptureRow, ProcessingDeps } from "./deps";

export interface JobContext {
  jobName: string;
  targetDate: string | null;
  openTasks: {
    id: string;
    title: string;
    status: string;
    due_date: string | null;
  }[];
  audience: string;
  today: string;
}

// Today as YYYY-MM-DD in the capture's timezone (en-CA formats dates that
// way). A bad timezone string from the phone must not fail the capture.
export function todayInTimezone(
  timeZone: string | null,
  now: Date = new Date(),
): string {
  const options = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  } as const;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      ...options,
      timeZone: timeZone ?? "UTC",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      ...options,
      timeZone: "UTC",
    }).format(now);
  }
}

export async function loadContext(
  deps: Pick<ProcessingDeps, "supabase">,
  capture: Pick<
    CaptureRow,
    "project_id" | "audience" | "client_timezone" | "submitted_at"
  >,
): Promise<JobContext> {
  const project = await deps.supabase
    .from("projects")
    .select("name, target_date")
    .eq("id", capture.project_id)
    .maybeSingle();
  if (project.error !== null) {
    throw new Error(`could not load the job: ${project.error.message}`);
  }
  if (project.data === null) {
    throw new Error("the capture's job no longer exists");
  }

  const tasks = await deps.supabase
    .from("tasks")
    .select("id, title, status, due_date")
    .eq("project_id", capture.project_id)
    .neq("status", "done")
    .order("position", { ascending: true });
  if (tasks.error !== null) {
    throw new Error(`could not load the job's tasks: ${tasks.error.message}`);
  }

  return {
    jobName: project.data.name,
    targetDate: project.data.target_date,
    openTasks: tasks.data,
    audience: capture.audience,
    // "Today" is the day the update was sent, not the processing time: a
    // capture retried overnight must not shift what "tomorrow" meant.
    today: todayInTimezone(
      capture.client_timezone,
      capture.submitted_at === null ? new Date() : new Date(capture.submitted_at),
    ),
  };
}
