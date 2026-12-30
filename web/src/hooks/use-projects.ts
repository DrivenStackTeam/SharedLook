import { useMutation, useQuery } from "@tanstack/react-query";

import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

// The projects list for one workspace. RLS already narrows it to what the
// caller may see: administrators get every project, everyone else only the
// ones they created or are assigned to.

export interface ProjectListRow {
  id: string;
  name: string;
  customerName: string | null;
  status: string;
  /** The first stage that isn't complete, or the last one; null = no stages. */
  currentStage: string | null;
}

export function projectsKey(workspaceId: string) {
  return ["projects", workspaceId] as const;
}

async function fetchProjects(workspaceId: string): Promise<ProjectListRow[]> {
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, customer_name, status, stages(name, status, position)")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  return (data ?? []).map((row) => {
    const stages = [...row.stages].sort((a, b) => a.position - b.position);
    const current =
      stages.find((s) => s.status !== "complete") ?? stages.at(-1) ?? null;
    return {
      id: row.id,
      name: row.name,
      customerName: row.customer_name,
      status: row.status,
      currentStage: current?.name ?? null,
    };
  });
}

export function useProjects(workspaceId: string) {
  return useQuery({
    queryKey: projectsKey(workspaceId),
    queryFn: () => fetchProjects(workspaceId),
  });
}

export interface NewProjectValues {
  name: string;
  customer: string;
  siteAddress: string;
  siteCity: string;
  siteState: string | null;
  sitePostalCode: string;
  externalRef: string;
}

export function useCreateProject(workspaceId: string) {
  return useMutation({
    mutationFn: async (values: NewProjectValues): Promise<string> => {
      const { data, error } = await supabase.rpc("create_project", {
        p_workspace: workspaceId,
        p_name: values.name,
        p_customer: values.customer || undefined,
        p_site_address: values.siteAddress || undefined,
        p_site_city: values.siteCity || undefined,
        p_site_state: values.siteState ?? undefined,
        p_site_postal_code: values.sitePostalCode || undefined,
        p_external_ref: values.externalRef || undefined,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: projectsKey(workspaceId) });
    },
  });
}
