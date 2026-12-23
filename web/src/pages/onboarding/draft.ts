import { useOutletContext } from "react-router";

// The company form travels across the two onboarding steps (details, then
// activities) in OnboardingLayout's state. A refresh empties it, and the
// activities step sends the visitor back to the first step.
export interface OnboardingDraft {
  companyName: string;
  stateCode: string | null;
}

export interface OnboardingContext {
  draft: OnboardingDraft;
  setDraft: (next: OnboardingDraft) => void;
}

export function useOnboarding(): OnboardingContext {
  return useOutletContext<OnboardingContext>();
}
