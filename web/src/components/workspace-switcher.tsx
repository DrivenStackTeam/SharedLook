import { Check } from "lucide-react";
import { useNavigate } from "react-router";

import { Sheet } from "@/components/ui/sheet";
import {
  rememberActiveWorkspace,
  type WorkspaceMembership,
} from "@/hooks/use-auth";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

function roleCaption(membership: WorkspaceMembership): string {
  return membership.isOwner ? "Owner" : "Team member";
}

function WorkspaceRow({
  membership,
  current,
  onPick,
}: {
  membership: WorkspaceMembership;
  current: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex min-h-14 w-full items-center gap-3 border-t border-line py-3 text-left outline-none focus-visible:shadow-focus-ring"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-highlight text-label text-ink">
        {initialsOf(membership.workspaceName)}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-[16px] leading-6 text-ink",
            current && "font-semibold",
          )}
        >
          {membership.workspaceName}
        </span>
        <span className="block text-caption text-grey">
          {roleCaption(membership)}
          {membership.workspaceStatus === "suspended" && " · Suspended"}
        </span>
      </span>
      {current && (
        <Check size={22} strokeWidth={1.75} className="shrink-0 text-deep-green" />
      )}
    </button>
  );
}

// F36 — the switch-workspace sheet: every workspace this person belongs to,
// owned ones first, plus the ways to get another.
export function WorkspaceSwitcher({
  open,
  onClose,
  memberships,
  currentWorkspaceId,
}: {
  open: boolean;
  onClose: () => void;
  memberships: WorkspaceMembership[];
  currentWorkspaceId: string;
}) {
  const navigate = useNavigate();
  const own = memberships.filter((m) => m.isOwner);
  const shared = memberships.filter((m) => !m.isOwner);

  function pick(membership: WorkspaceMembership) {
    rememberActiveWorkspace(membership.workspaceId);
    onClose();
    navigate(`/w/${membership.workspaceId}`);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Workspaces">
      {own.length > 0 && (
        <>
          <p className="pb-2 text-overline text-grey">Your workspaces</p>
          {own.map((m) => (
            <WorkspaceRow
              key={m.workspaceId}
              membership={m}
              current={m.workspaceId === currentWorkspaceId}
              onPick={() => pick(m)}
            />
          ))}
        </>
      )}
      {shared.length > 0 && (
        <>
          <p className={cn("pb-2 text-overline text-grey", own.length > 0 && "pt-5")}>
            Shared with you
          </p>
          {shared.map((m) => (
            <WorkspaceRow
              key={m.workspaceId}
              membership={m}
              current={m.workspaceId === currentWorkspaceId}
              onPick={() => pick(m)}
            />
          ))}
        </>
      )}

      <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4 pb-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate("/invite");
          }}
          className="text-left text-link-sm text-deep-green outline-none focus-visible:shadow-focus-ring"
        >
          Accept an invitation
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate("/onboarding/new");
          }}
          className="text-left text-link-sm text-deep-green outline-none focus-visible:shadow-focus-ring"
        >
          Create your own workspace
        </button>
      </div>
    </Sheet>
  );
}
