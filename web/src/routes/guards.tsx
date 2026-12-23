import type { ReactNode } from "react";
import { Navigate, useParams } from "react-router";

import { useAuth, storedActiveWorkspace } from "@/hooks/use-auth";
import { APP_NAME } from "@/lib/config";
import {
  destination,
  resolveRedirect,
  type Area,
  type AuthSnapshot,
} from "@/routes/redirect";

function LoadingScreen() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-app">
      <p className="text-label text-grey">{APP_NAME}…</p>
    </main>
  );
}

function useSnapshot(): { snapshot: AuthSnapshot; isLoading: boolean } {
  const { user, emailVerified, memberships, isLoading } = useAuth();
  const params = useParams();

  return {
    isLoading,
    snapshot: {
      signedIn: user !== null,
      emailVerified,
      memberships: memberships.map((m) => ({
        workspaceId: m.workspaceId,
        workspaceStatus: m.workspaceStatus,
      })),
      // The workspace in the URL wins; otherwise the remembered one.
      activeWorkspaceId: params["workspaceId"] ?? storedActiveWorkspace(),
    },
  };
}

export function Guard({ area, children }: { area: Area; children: ReactNode }) {
  const { snapshot, isLoading } = useSnapshot();

  if (isLoading) return <LoadingScreen />;

  const to = resolveRedirect(snapshot, area);
  if (to !== null) return <Navigate to={to} replace />;

  return <>{children}</>;
}

// The "/" route: nothing renders here, it only forwards to wherever the
// visitor belongs (sign-in, verification, onboarding, or their workspace).
export function RootRedirect() {
  const { snapshot, isLoading } = useSnapshot();

  if (isLoading) return <LoadingScreen />;

  return <Navigate to={destination(snapshot)} replace />;
}
