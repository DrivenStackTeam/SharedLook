// Every routing rule in one place, as a pure function so it can be tested.
//
// Areas: "public" (login, signup), "onboarding" (company setup), "app"
// (everything behind the shell).

export type Area = "public" | "onboarding" | "app";

export interface AuthState {
  signedIn: boolean;
  hasMembership: boolean;
}

// Returns the path to send the visitor to, or null when they are allowed
// where they are.
export function resolveRedirect(state: AuthState, area: Area): string | null {
  if (!state.signedIn) {
    return area === "public" ? null : "/login";
  }
  if (!state.hasMembership) {
    return area === "onboarding" ? null : "/onboarding/company";
  }
  return area === "app" ? null : "/jobs";
}
