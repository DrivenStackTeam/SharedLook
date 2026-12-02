import type { ReactNode } from "react";
import { Navigate } from "react-router";

import { useAuth } from "@/hooks/use-auth";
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
