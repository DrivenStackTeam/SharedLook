import { useQuery } from "@tanstack/react-query";

import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

// Owner and office only. RLS already hides both tables from crew, so these
// hooks are only mounted behind the same canEdit check the UI uses.

export function clientLinkKey(jobId: string | undefined) {
  return ["client-link", jobId] as const;
}

export function clientMessagesKey(jobId: string | undefined) {
  return ["client-messages", jobId] as const;
}

export interface ClientLink {
  id: string;
  token: string;
}

async function fetchClientLink(jobId: string): Promise<ClientLink | null> {
  const { data, error } = await supabase
    .from("client_links")
    .select("id, token")
    .eq("project_id", jobId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// data === null means the job has no active link yet.
export function useClientLink(jobId: string | undefined) {
  return useQuery({
    queryKey: clientLinkKey(jobId),
    enabled: jobId !== undefined,
    queryFn: () => (jobId === undefined ? null : fetchClientLink(jobId)),
  });
}

// The insert names no token: the database generates it, and the row comes
// back through the normal select so the card can show the fresh link.
export async function createClientLink(input: {
  organizationId: string;
  projectId: string;
}): Promise<void> {
  const { error } = await supabase.from("client_links").insert({
    organization_id: input.organizationId,
    project_id: input.projectId,
  });
  if (error) throw error;
  await queryClient.invalidateQueries({
    queryKey: clientLinkKey(input.projectId),
  });
}

// Reset = revoke, then create. Two steps on purpose: a partial unique
// index allows one active link per job, so the old one must die first.
export async function resetClientLink(input: {
  organizationId: string;
  projectId: string;
}): Promise<void> {
  const { error } = await supabase
    .from("client_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("project_id", input.projectId)
    .is("revoked_at", null);
  if (error) throw error;
  await createClientLink(input);
}

export interface ClientMessageRow {
  id: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

async function fetchClientMessages(jobId: string): Promise<ClientMessageRow[]> {
  const { data, error } = await supabase
    .from("client_messages")
    .select("id, body, created_at, read_at")
    .eq("project_id", jobId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    readAt: row.read_at,
  }));
}

// Polls while the job page is open, so a homeowner reply shows within 15
// seconds without anyone refreshing.
export function useClientMessages(jobId: string | undefined) {
  return useQuery({
    queryKey: clientMessagesKey(jobId),
    enabled: jobId !== undefined,
    refetchInterval: 15_000,
    queryFn: () => (jobId === undefined ? [] : fetchClientMessages(jobId)),
  });
}

// read_at is the one column the browser may write on this table. The jobs
// list is invalidated too, so its unread dot clears.
export async function markClientMessagesRead(jobId: string): Promise<void> {
  const { error } = await supabase
    .from("client_messages")
    .update({ read_at: new Date().toISOString() })
    .eq("project_id", jobId)
    .is("read_at", null);
  if (error) throw error;
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: clientMessagesKey(jobId) }),
    queryClient.invalidateQueries({ queryKey: ["jobs"] }),
  ]);
}
