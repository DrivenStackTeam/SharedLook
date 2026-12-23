// Every routing rule in one place, as pure functions so they can be tested.
//
// Areas:
//   public     login, signup, reset-request, accept-invitation placeholder
//   verify     the 6-digit email verification screen (works signed out,
//              right after sign-up, when there is no session yet)
//   reset      choose-a-new-password (needs the recovery session, so it must
//              accept both signed-in and signed-out visitors)
//   onboarding company details + business activities (any signed-in verified
//              person may create a workspace, even one who already has some)
//   activate   the activation chooser and code entry (needs a workspace that
//              is still pending activation)
//   workspace  /w/:workspaceId and everything behind it

export type Area =
  | "public"
  | "verify"
  | "reset"
  | "onboarding"
  | "activate"
  | "workspace";

export interface MembershipLite {
  workspaceId: string;
  workspaceStatus: string;
}

export interface AuthSnapshot {
  signedIn: boolean;
  emailVerified: boolean;
  memberships: MembershipLite[];
  // The workspace in the URL, or the remembered one. May be stale or wrong:
  // activeOf() falls back to the first membership.
  activeWorkspaceId: string | null;
}

function activeOf(auth: AuthSnapshot): MembershipLite | null {
  return (
    auth.memberships.find((m) => m.workspaceId === auth.activeWorkspaceId) ??
    auth.memberships[0] ??
    null
  );
}

// Where a visitor belongs right now, regardless of where they are.
export function destination(auth: AuthSnapshot): string {
  if (!auth.signedIn) return "/login";
  if (!auth.emailVerified) return "/verify";
  const active = activeOf(auth);
  if (active === null) return "/onboarding/company";
  if (active.workspaceStatus === "pending_activation") {
    return "/onboarding/activate";
  }
  return `/w/${active.workspaceId}`;
}

// Returns the path to send the visitor to, or null when they are allowed
// where they are.
export function resolveRedirect(
  auth: AuthSnapshot,
  area: Area,
): string | null {
  // The recovery link signs the visitor in on arrival, so this screen must
  // accept everyone.
  if (area === "reset") return null;

  if (!auth.signedIn) {
    // /verify works without a session: sign-up sends the code before the
    // first sign-in.
    return area === "public" || area === "verify" ? null : "/login";
  }

  if (!auth.emailVerified) {
    return area === "verify" ? null : "/verify";
  }

  switch (area) {
    case "public":
    case "verify":
      return destination(auth);
    case "onboarding":
      return null;
    case "activate": {
      const active = activeOf(auth);
      if (active === null) return "/onboarding/company";
      return active.workspaceStatus === "pending_activation"
        ? null
        : destination(auth);
    }
    case "workspace": {
      const active = activeOf(auth);
      if (active === null) return "/onboarding/company";
      return active.workspaceStatus === "pending_activation"
        ? "/onboarding/activate"
        : null;
    }
  }
}
