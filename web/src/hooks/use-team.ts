import {
  teammateCreatedSchema,
  type NewTeammate,
  type TeammateCreated,
} from "@sharedlook/shared";
import { useQuery } from "@tanstack/react-query";

import { apiPost } from "@/lib/api";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

export function teamListKey(organizationId: string | undefined) {
  return ["team", "list", organizationId] as const;
}

export interface TeamMember {
  id: string;
  // The auth user id — what captures.author_id and activity.actor_id carry.
  userId: string;
  fullName: string | null;
  email: string | null;
  role: string;
}

async function fetchTeam(organizationId: string): Promise<TeamMember[]> {
  // The organization filter is explicit, not left to RLS alone.
  const { data, error } = await supabase
    .from("memberships")
    .select("id, user_id, full_name, email, role")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
  }));
}

export function useTeam(organizationId: string | undefined) {
  return useQuery({
    queryKey: teamListKey(organizationId),
    enabled: organizationId !== undefined,
    queryFn: () =>
      organizationId === undefined ? [] : fetchTeam(organizationId),
  });
}

// Goes through the API: creating the account needs the secret key, and the
// memberships table can't be written with the browser's key at all.
export async function addTeammate(
  input: NewTeammate,
): Promise<TeammateCreated> {
  const created = teammateCreatedSchema.parse(
    await apiPost<unknown>("/teammates", input),
  );
  await queryClient.invalidateQueries({ queryKey: ["team"] });
  return created;
}
