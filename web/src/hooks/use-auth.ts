import type { Session } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";

import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

export interface Membership {
  organizationId: string;
  organizationName: string;
  trade: string | null;
  role: string;
  fullName: string | null;
}

const SESSION_KEY = ["auth", "session"] as const;

export function membershipKey(userId: string | undefined) {
  return ["membership", userId] as const;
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

async function fetchMembership(userId: string): Promise<Membership | null> {
  const { data, error } = await supabase
    .from("memberships")
    .select("role, full_name, organizations(id, name, trade)")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.organizations) return null;
  return {
    organizationId: data.organizations.id,
    organizationName: data.organizations.name,
    trade: data.organizations.trade,
    role: data.role,
    fullName: data.full_name,
  };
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

  const membershipQuery = useQuery({
    queryKey: membershipKey(userId),
    enabled: userId !== undefined,
    queryFn: () =>
      userId === undefined ? null : fetchMembership(userId),
  });

  return {
    user,
    mustChangePassword: mustChangeFlag === true,
    membership: membershipQuery.data ?? null,
    isLoading:
      sessionQuery.isPending ||
      (userId !== undefined && membershipQuery.isPending),
    signOut,
  };
}
