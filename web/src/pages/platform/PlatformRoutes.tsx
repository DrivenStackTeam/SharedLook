import { Navigate, NavLink, Route, Routes } from "react-router";

import { LogoMark } from "@/components/logo";
import { cn } from "@/lib/utils";
import PlatformActivationCodes from "./ActivationCodes";
import PlatformAudit from "./Audit";
import PlatformWorkspaceDetail from "./WorkspaceDetail";
import PlatformWorkspaces from "./Workspaces";

// Teresa's area. Loaded lazily and linked from nowhere; the api answers 404
// to anyone who isn't a platform admin, so these pages render "Not found."
// for everyone else.
export default function PlatformRoutes() {
  return (
    <div className="min-h-dvh bg-app">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
          <div className="flex items-center gap-2.5">
            <LogoMark className="size-8" />
            <span className="text-headline text-ink">Platform</span>
          </div>
          <nav className="flex items-center gap-6">
            {[
              ["workspaces", "Workspaces"],
              ["activation-codes", "Activation codes"],
              ["audit", "Audit log"],
            ].map(([to, title]) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    "text-label",
                    isActive ? "font-semibold text-ink" : "text-grey hover:text-ink",
                  )
                }
              >
                {title}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <Routes>
          <Route index element={<Navigate to="workspaces" replace />} />
          <Route path="workspaces" element={<PlatformWorkspaces />} />
          <Route path="workspaces/:id" element={<PlatformWorkspaceDetail />} />
          <Route path="activation-codes" element={<PlatformActivationCodes />} />
          <Route path="audit" element={<PlatformAudit />} />
          <Route path="*" element={<Navigate to="workspaces" replace />} />
        </Routes>
      </main>
    </div>
  );
}
