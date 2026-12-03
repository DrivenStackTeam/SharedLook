import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/hooks/use-auth";
import { canEditJobs } from "@/hooks/use-jobs";
import { supabase } from "@/lib/supabase";

export function activityListKey(projectId: string | undefined) {
  return ["activity", "list", projectId] as const;
}

export interface ActivityItem {
  id: string;
  actorId: string | null;
  type: string;
  summary: string;
  visibility: string;
  createdAt: string;
}

async function fetchActivity(
  projectId: string,
  teamOnly: boolean,
): Promise<ActivityItem[]> {
  let query = supabase
    .from("activity")
    .select("id, actor_id, type, summary, visibility, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (teamOnly) query = query.eq("visibility", "team");
  const { data, error } = await query;
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    actorId: row.actor_id,
    type: row.type,
    summary: row.summary,
    visibility: row.visibility,
    createdAt: row.created_at,
  }));
}

// The job's timeline, newest first. Crew see team items only; owner and
// office also see what went out to the client.
export function useActivity(projectId: string | undefined) {
  const { membership } = useAuth();
  const teamOnly = !canEditJobs(membership?.role);
  return useQuery({
    queryKey: [...activityListKey(projectId), teamOnly] as const,
    enabled: projectId !== undefined && membership !== null,
    queryFn: () =>
      projectId === undefined ? [] : fetchActivity(projectId, teamOnly),
  });
}
