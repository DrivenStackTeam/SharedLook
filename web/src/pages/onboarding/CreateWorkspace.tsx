import { Check } from "lucide-react";
import { useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { LogoMark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { useActiveMembership } from "@/hooks/use-auth";

// F37 — the pitch shown before an existing member sets up a second company
// workspace. New visitors never see it; they go straight to company details.
export default function CreateWorkspace() {
  const navigate = useNavigate();
  const current = useActiveMembership();

  const bullets = [
    "Work shared with you by other companies stays with them",
    ...(current !== null
      ? [`You keep working with ${current.workspaceName} as before`]
      : []),
    "You choose a plan before anything is charged",
  ];

  return (
    <Screen
      footer={
        <div className="flex flex-col gap-3">
          <Button className="w-full" onClick={() => navigate("/onboarding/company")}>
            Continue
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => navigate(-1)}
          >
            Not now
          </Button>
        </div>
      }
    >
      <div className="pt-6">
        <LogoMark />
      </div>
      <h1 className="mt-6 text-display text-ink">Create your own workspace</h1>
      <p className="mt-2 text-body-lg text-body">
        Set up SharedLook for your own company. Your login and details carry
        over.
      </p>

      <ul className="mt-6 flex flex-col gap-4">
        {bullets.map((bullet) => (
          <li key={bullet} className="flex items-start gap-3">
            <Check
              size={22}
              strokeWidth={1.75}
              className="mt-0.5 shrink-0 text-deep-green"
            />
            <span className="text-[16px] leading-6 text-body">{bullet}</span>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
