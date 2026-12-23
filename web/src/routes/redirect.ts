// Every routing rule in one place, as a pure function so it can be tested.
//
// Areas: "public" (login, signup), "set-password" (forced first-login
// password change), "app" (everything behind a session). The onboarding area
// returns with the workspace setup screens; until then a signed-in user with
// no workspace lands on the placeholder home like everyone else.

export type Area = "public" | "set-password" | "app";

export interface AuthState {
  signedIn: boolean;
  mustChangePassword: boolean;
}

// Returns the path to send the visitor to, or null when they are allowed
// where they are.
export function resolveRedirect(state: AuthState, area: Area): string | null {
  if (!state.signedIn) {
    return area === "public" ? null : "/login";
  }
  if (state.mustChangePassword) {
    return area === "set-password" ? null : "/set-password";
  }
  return area === "app" ? null : "/home";
}
