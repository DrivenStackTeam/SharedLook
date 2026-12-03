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
  hasUnreadMessages: boolean;
}

async function fetchJobs(organizationId: string): Promise<JobListItem[]> {
  // Crew can't read client_messages, so RLS hands them an empty embed and
  // the unread dot simply never shows for them.
  const { data, error } = await supabase
    .from("projects")
    .select(
      "id, name, client_name, target_date, tasks(status), client_messages(read_at)",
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
      "id, organization_id, name, address, client_name, client_phone, client_email, target_date, tasks(id, title, status, position)",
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
    tasks: data.tasks,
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
