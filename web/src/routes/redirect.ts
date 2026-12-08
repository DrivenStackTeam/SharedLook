// Every routing rule in one place, as a pure function so it can be tested.
//
// Areas: "public" (login, signup), "set-password" (forced first-login
// password change), "onboarding" (company setup), "app" (everything behind
// the shell).

export type Area = "public" | "set-password" | "onboarding" | "app";

export interface AuthState {
  signedIn: boolean;
  mustChangePassword: boolean;
  hasMembership: boolean;
}

// Returns the path to send the visitor to, or null when they are allowed
// where they are.
export function resolveRedirect(state: AuthState, area: Area): string | null {
  if (!state.signedIn) {
    return area === "public" ? null : "/login";
  }
  // Before membership: a freshly added teammate has both a membership and
  // the flag, and the password change must come first.
  if (state.mustChangePassword) {
    return area === "set-password" ? null : "/set-password";
  }
  if (!state.hasMembership) {
    return area === "onboarding" ? null : "/onboarding/company";
  }
  return area === "app" ? null : "/projects";
}
