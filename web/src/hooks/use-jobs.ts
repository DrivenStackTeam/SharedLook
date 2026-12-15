import { useQuery } from "@tanstack/react-query";

import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

// Both keys share the ["jobs"] prefix so one invalidation refreshes the
// list and every open detail screen after any change.
export function jobsListKey(organizationId: string | undefined) {
  return ["jobs", "list", organizationId] as const;
}

export function jobKey(jobId: string | undefined) {
  return ["jobs", "detail", jobId] as const;
}

// Owners and office staff edit jobs; crew read them. RLS enforces this on
// the server — the UI only hides controls that would fail anyway.
export function canEditJobs(role: string | undefined): boolean {
  return role === "owner" || role === "office";
}

export interface JobListItem {
  id: string;
  name: string;
  clientName: string | null;
  targetDate: string | null;
  tasksDone: number;
  tasksTotal: number;
  // Open tasks without an assignee — feeds the owner-side "needs assigning"
  // hint. Always 0 for crew, who only ever receive their own tasks.
  tasksUnassigned: number;
  // Ids of the tasks this user can see. Crew get only their own, so the
  // Projects list can spot newly assigned work by comparing against the ids
  // they saw last time (lib/seen-tasks).
  taskIds: string[];
  hasUnreadMessages: boolean;
}

async function fetchJobs(organizationId: string): Promise<JobListItem[]> {
  // Crew can't read client_messages, so RLS hands them an empty embed and
  // the unread dot simply never shows for them. The same applies to tasks:
  // crew receive only the ones assigned to them.
  const { data, error } = await supabase
    .from("projects")
    .select(
      "id, name, client_name, target_date, tasks(id, status, assignee_id), client_messages(read_at)",
    )
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    clientName: row.client_name,
    targetDate: row.target_date,
    tasksDone: row.tasks.filter((task) => task.status === "done").length,
    tasksTotal: row.tasks.length,
    tasksUnassigned: row.tasks.filter(
      (task) => task.assignee_id === null && task.status !== "done",
    ).length,
    taskIds: row.tasks.map((task) => task.id),
    hasUnreadMessages: row.client_messages.some(
      (message) => message.read_at === null,
    ),
  }));
}

export function useJobs(organizationId: string | undefined) {
  return useQuery({
    queryKey: jobsListKey(organizationId),
    enabled: organizationId !== undefined,
    queryFn: () =>
      organizationId === undefined ? [] : fetchJobs(organizationId),
  });
}

export interface JobTask {
  id: string;
  title: string;
  status: string;
  position: number | null;
  assigneeId: string | null;
}

export interface JobDetail {
  id: string;
  organizationId: string;
  name: string;
  address: string | null;
  clientName: string | null;
  clientPhone: string | null;
  clientEmail: string | null;
  targetDate: string | null;
  tasks: JobTask[];
}

async function fetchJob(jobId: string): Promise<JobDetail | null> {
  const { data, error } = await supabase
    .from("projects")
    .select(
      "id, organization_id, name, address, client_name, client_phone, client_email, target_date, tasks(id, title, status, position, assignee_id)",
    )
    .eq("id", jobId)
    .order("position", { referencedTable: "tasks", ascending: true })
    .order("created_at", { referencedTable: "tasks", ascending: true })
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;
  return {
    id: data.id,
    organizationId: data.organization_id,
    name: data.name,
    address: data.address,
    clientName: data.client_name,
    clientPhone: data.client_phone,
    clientEmail: data.client_email,
    targetDate: data.target_date,
    tasks: data.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      position: task.position,
      assigneeId: task.assignee_id,
    })),
  };
}

// data === null means the job doesn't exist or isn't visible to this user.
export function useJob(jobId: string | undefined) {
  return useQuery({
    queryKey: jobKey(jobId),
    enabled: jobId !== undefined,
    queryFn: () => (jobId === undefined ? null : fetchJob(jobId)),
  });
}

export async function setTaskDone(
  taskId: string,
  done: boolean,
): Promise<void> {
  const { error } = await supabase
    .from("tasks")
    .update({ status: done ? "done" : "todo" })
    .eq("id", taskId);
  if (error) throw error;
  await queryClient.invalidateQueries({ queryKey: ["jobs"] });
}

// Assigning goes through the assign_task function, never a direct column
// update: the database writes the activity entry and checks the assignee is
// on the team. null unassigns (the argument is omitted; the function's
// default is null).
export async function assignTask(
  taskId: string,
  assigneeId: string | null,
): Promise<void> {
  const { error } = await supabase.rpc(
    "assign_task",
    assigneeId === null
      ? { p_task_id: taskId }
      : { p_task_id: taskId, p_assignee: assigneeId },
  );
  if (error) throw error;
  await queryClient.invalidateQueries({ queryKey: ["jobs"] });
  await queryClient.invalidateQueries({ queryKey: ["activity"] });
}

export async function addTask(input: {
  organizationId: string;
  projectId: string;
  title: string;
  position: number;
}): Promise<void> {
  const { error } = await supabase.from("tasks").insert({
    organization_id: input.organizationId,
    project_id: input.projectId,
    title: input.title,
    position: input.position,
  });
  if (error) throw error;
  await queryClient.invalidateQueries({ queryKey: ["jobs"] });
}
