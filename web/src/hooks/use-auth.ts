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

// The workspace last visited through /w/:workspaceId, remembered across
// visits so "/" can go straight back to it.
const ACTIVE_WORKSPACE_KEY = "sharedlook.active-workspace";

export function rememberActiveWorkspace(workspaceId: string): void {
  try {
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId);
  } catch {
    // Private browsing can refuse storage; routing then falls back to the
    // first membership, which is fine.
  }
}

export function storedActiveWorkspace(): string | null {
  try {
    return localStorage.getItem(ACTIVE_WORKSPACE_KEY);
  } catch {
    return null;
  }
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
  try {
    localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
  } catch {
    // Nothing to clean if storage is unavailable.
  }
  queryClient.clear();
}

// RLS lets a person read their own membership rows in any workspace status,
// so a pending workspace still counts as "has a workspace" and routing can
// send them to the activation step.
async function fetchMemberships(
  userId: string,
): Promise<WorkspaceMembership[]> {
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

// Everyone signed in gets a profile row. It is created here, from the name
// typed at sign-up (kept in user_metadata), the first time the app loads
// with a verified session and finds none. ignoreDuplicates makes the insert
// safe to race: a second tab or a re-render just does nothing.
async function ensureProfile(userId: string, fallbackName: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("user_id, full_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (data !== null) return data;

  const { error: insertError } = await supabase
    .from("profiles")
    .upsert(
      { user_id: userId, full_name: fallbackName },
      { onConflict: "user_id", ignoreDuplicates: true },
    );
  if (insertError) throw insertError;
  return { user_id: userId, full_name: fallbackName };
}

// The membership routing considers "active": the remembered workspace if the
// person still belongs to it, otherwise their first one.
export function useActiveMembership(): WorkspaceMembership | null {
  const { memberships } = useAuth();
  const stored = storedActiveWorkspace();
  return (
    memberships.find((m) => m.workspaceId === stored) ??
    memberships[0] ??
    null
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
  const emailVerified = user?.email_confirmed_at != null;

  const membershipsQuery = useQuery({
    queryKey: membershipsKey(userId),
    enabled: userId !== undefined && emailVerified,
    queryFn: () => (userId === undefined ? [] : fetchMemberships(userId)),
  });

  const metadataName: unknown = user?.user_metadata["full_name"];
  const fallbackName =
    typeof metadataName === "string" && metadataName.trim() !== ""
      ? metadataName.trim()
      : (user?.email ?? "Member");

  useQuery({
    queryKey: ["profile", userId],
    enabled: userId !== undefined && emailVerified,
    staleTime: Infinity,
    queryFn: () =>
      userId === undefined
        ? null
        : ensureProfile(userId, fallbackName),
  });

  const memberships = membershipsQuery.data ?? [];

  return {
    user,
    emailVerified,
    memberships,
    isLoading:
      sessionQuery.isPending ||
      (userId !== undefined && emailVerified && membershipsQuery.isPending),
    signOut,
  };
}
