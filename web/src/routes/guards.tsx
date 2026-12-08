import type { ReactNode } from "react";
import { Navigate } from "react-router";

import { useAuth } from "@/hooks/use-auth";
import { canEditJobs } from "@/hooks/use-jobs";
import { APP_NAME } from "@/lib/config";
import { resolveRedirect, type Area } from "@/routes/redirect";

function LoadingScreen() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background">
      <p className="text-sm font-medium text-muted-foreground">{APP_NAME}…</p>
    </main>
  );
}

export function Guard({ area, children }: { area: Area; children: ReactNode }) {
  const { user, mustChangePassword, membership, isLoading } = useAuth();

  if (isLoading) return <LoadingScreen />;

  const to = resolveRedirect(
    {
      signedIn: user !== null,
      mustChangePassword,
      hasMembership: membership !== null,
    },
    area,
  );
  if (to !== null) return <Navigate to={to} replace />;

  return <>{children}</>;
}

// Owner and office only: crew are sent back to Projects. RLS enforces this
// on the server — the guard only hides screens that would show nothing.
export function RoleGuard({ children }: { children: ReactNode }) {
  const { membership, isLoading } = useAuth();

  if (isLoading) return <LoadingScreen />;
  if (!canEditJobs(membership?.role)) {
    return <Navigate to="/projects" replace />;
  }

  return <>{children}</>;
}
