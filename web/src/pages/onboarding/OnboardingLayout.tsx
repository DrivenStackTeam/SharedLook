import { useState } from "react";
import { Outlet } from "react-router";

import type { OnboardingContext, OnboardingDraft } from "./draft";

export default function OnboardingLayout() {
  const [draft, setDraft] = useState<OnboardingDraft>({
    companyName: "",
    stateCode: null,
  });

  return <Outlet context={{ draft, setDraft } satisfies OnboardingContext} />;
}
