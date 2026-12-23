import type { Session } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";

import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

// One person can belong to several workspaces, with a role in each.
export interface WorkspaceMembership {
  workspaceId: string;
  workspaceName: string;
  workspaceStatus: string;
  role: string;
  isOwner: boolean;
}

const SESSION_KEY = ["auth", "session"] as const;

export function membershipsKey(userId: string | undefined) {
  return ["memberships", userId] as const;
}

// One subscription for the whole app. The callback must only touch the query
// cache: awaiting another Supabase call inside it deadlocks the client.
supabase.auth.onAuthStateChange((_event, session) => {
  queryClient.setQueryData(SESSION_KEY, session);
});

// The only way to sign out. Clearing the cache afterwards means the next
// user on this browser never sees the previous user's data.
export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
  queryClient.clear();
}

// Called from the set-password screen. The refresh matters: the access token
// issued at login still carries must_change_password=true, and the fresh
// session must be in the cache before the page navigates, or the route guard
// reads the stale one and bounces straight back to /set-password.
export async function completePasswordChange(
  newPassword: string,
): Promise<void> {
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
    data: { must_change_password: false },
  });
  if (error) throw error;

  const { data, error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) throw refreshError;
  queryClient.setQueryData(SESSION_KEY, data.session);
}

// RLS lets a person read their own membership rows in any workspace status,
// so a pending workspace still counts as "has a workspace" and routing can
// send them past onboarding.
async function fetchMemberships(userId: string): Promise<WorkspaceMembership[]> {
  const { data, error } = await supabase
    .from("memberships")
    .select("workspace_id, role, is_owner, workspaces(id, name, status)")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).flatMap((row) =>
    row.workspaces === null
      ? []
      : [
          {
            workspaceId: row.workspaces.id,
            workspaceName: row.workspaces.name,
            workspaceStatus: row.workspaces.status,
            role: row.role,
            isOwner: row.is_owner,
          },
        ],
  );
}

export function useAuth() {
  const sessionQuery = useQuery({
    queryKey: SESSION_KEY,
    queryFn: async (): Promise<Session | null> => {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      return data.session;
    },
    staleTime: Infinity,
  });

  const user = sessionQuery.data?.user ?? null;
  const userId = user?.id;
  const mustChangeFlag: unknown = user?.user_metadata["must_change_password"];

  const membershipsQuery = useQuery({
    queryKey: membershipsKey(userId),
    enabled: userId !== undefined,
    queryFn: () => (userId === undefined ? [] : fetchMemberships(userId)),
  });

  return {
    user,
    mustChangePassword: mustChangeFlag === true,
    memberships: membershipsQuery.data ?? [],
    isLoading:
      sessionQuery.isPending ||
      (userId !== undefined && membershipsQuery.isPending),
    signOut,
  };
}
