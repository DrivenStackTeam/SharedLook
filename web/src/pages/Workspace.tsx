import { ChevronDown, FolderOpen, LogOut, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import Screen from "@/components/layout/Screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InitialsTile, ItemCard } from "@/components/ui/item-card";
import { Note } from "@/components/ui/note";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { rememberActiveWorkspace, useAuth } from "@/hooks/use-auth";
import { useProjects } from "@/hooks/use-projects";
import { initialsOf } from "@/lib/format";

const STATUS_LABELS: Record<string, string> = {
  handed_off: "Handed off",
  archived: "Archived",
};

// The workspace home: the projects list (Figma A1/A2, without the tab bar,
// which arrives with later features). Administrators and Managers also get
// "New project".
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

  const projectsQuery = useProjects(workspaceId ?? "");

  // A URL for a workspace this person doesn't belong to: let the root
  // redirect pick somewhere that exists.
  if (membership === null || workspaceId === undefined) {
    return <Navigate to="/" replace />;
  }

  const canCreate =
    membership.role === "administrator" || membership.role === "manager";
  const projects = projectsQuery.data ?? [];

  async function handleSignOut() {
    await signOut();
    navigate("/login");
  }

  return (
    <Screen
      width="wide"
      top={
        <div className="flex h-14 items-center justify-between gap-2 px-6 pt-3">
          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            className="flex min-w-0 items-center gap-2.5 rounded-full border border-line bg-surface py-1.5 pr-3 pl-1.5 shadow-card outline-none focus-visible:shadow-focus-ring"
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
          <button
            type="button"
            onClick={() => void handleSignOut()}
            aria-label="Sign out"
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-grey outline-none hover:bg-segment hover:text-ink focus-visible:shadow-focus-ring"
          >
            <LogOut size={20} strokeWidth={1.75} />
          </button>
        </div>
      }
      footer={
        canCreate ? (
          <Button
            className="w-full"
            onClick={() => navigate(`/w/${workspaceId}/projects/new`)}
          >
            <Plus strokeWidth={2} />
            New project
          </Button>
        ) : undefined
      }
    >
      <h1 className="mt-2 text-display text-ink">Projects</h1>
      <p className="mt-1 text-body-lg text-body">
        {membership.workspaceName} installs, one checklist chain each.
      </p>

      {membership.workspaceStatus === "suspended" && (
        <div className="mt-5">
          <Note tone="warning">
            This workspace is suspended. Contact SharedLook to restore access.
          </Note>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 pb-4">
        {projectsQuery.isPending ? (
          <p className="text-secondary text-grey">Loading projects…</p>
        ) : projectsQuery.isError ? (
          <Note tone="error">Projects couldn’t load. Pull to refresh.</Note>
        ) : projects.length === 0 ? (
          <EmptyState
            icon={FolderOpen}
            title="No projects yet"
            hint={
              canCreate
                ? "Create the first project to start its stage chain."
                : "Projects you’re assigned to will show up here."
            }
          />
        ) : (
          projects.map((project) => (
            <ItemCard
              key={project.id}
              leading={<InitialsTile text={initialsOf(project.name)} />}
              title={project.name}
              caption={[project.customerName, project.currentStage ?? "No stages yet"]
                .filter(Boolean)
                .join(" · ")}
              trailing={
                project.status !== "active" ? (
                  <Badge tone="neutral">
                    {STATUS_LABELS[project.status] ?? project.status}
                  </Badge>
                ) : undefined
              }
              chevron
              onClick={() => navigate(`/w/${workspaceId}/p/${project.id}`)}
            />
          ))
        )}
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
