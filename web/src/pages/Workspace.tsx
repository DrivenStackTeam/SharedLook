import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Note } from "@/components/ui/note";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { rememberActiveWorkspace, useAuth } from "@/hooks/use-auth";
import { initialsOf } from "@/lib/format";

const ROLE_LABELS: Record<string, string> = {
  administrator: "Administrator",
  manager: "Manager",
  contributor: "Contributor",
  viewer: "Viewer",
};

// The workspace home. For now it only proves the account flow end to end;
// projects and the rest of the app land here in later tasks.
export default function Workspace() {
  const navigate = useNavigate();
  const params = useParams();
  const workspaceId = params["workspaceId"];
  const { memberships, signOut } = useAuth();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const membership =
    memberships.find((m) => m.workspaceId === workspaceId) ?? null;

  useEffect(() => {
    if (membership !== null) rememberActiveWorkspace(membership.workspaceId);
  }, [membership]);

  // A URL for a workspace this person doesn't belong to: let the root
  // redirect pick somewhere that exists.
  if (membership === null) return <Navigate to="/" replace />;

  async function handleSignOut() {
    await signOut();
    navigate("/login");
  }

  return (
    <Screen
      top={
        <div className="flex h-14 items-center px-6 pt-3">
          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            className="flex max-w-full items-center gap-2.5 rounded-full border border-line bg-surface py-1.5 pr-3 pl-1.5 shadow-card outline-none focus-visible:shadow-focus-ring"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-highlight text-caption font-semibold text-ink">
              {initialsOf(membership.workspaceName)}
            </span>
            <span className="truncate text-label text-ink">
              {membership.workspaceName}
            </span>
            <ChevronDown
              size={18}
              strokeWidth={1.75}
              className="shrink-0 text-grey"
            />
          </button>
        </div>
      }
      footer={
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => void handleSignOut()}
        >
          Sign out
        </Button>
      }
    >
      <h1 className="mt-4 text-display text-ink">{membership.workspaceName}</h1>
      <p className="mt-2 text-body-lg text-body">
        You’re signed in as {ROLE_LABELS[membership.role] ?? membership.role}
        {membership.isOwner ? " (owner)" : ""}.
      </p>

      {membership.workspaceStatus === "suspended" && (
        <div className="mt-6">
          <Note tone="warning">
            This workspace is suspended. Contact SharedLook to restore access.
          </Note>
        </div>
      )}

      <div className="mt-6">
        <Note tone="info">
          Projects and invitations arrive in the next part of the build.
        </Note>
      </div>

      <WorkspaceSwitcher
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        memberships={memberships}
        currentWorkspaceId={membership.workspaceId}
      />
    </Screen>
  );
}
