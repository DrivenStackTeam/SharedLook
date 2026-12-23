import { KeyRound, Users, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { StepHeader } from "@/components/ui/step-header";
import { useActiveMembership } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

// F13 — choose how the workspace starts. This build offers the activation
// code and contact-sales paths; self-serve plans come later.
const OPTIONS: ReadonlyArray<{
  id: "code" | "sales";
  icon: LucideIcon;
  title: string;
  body: string;
}> = [
  {
    id: "code",
    icon: KeyRound,
    title: "Enter activation code",
    body: "For approved pilot customers and existing business agreements.",
  },
  {
    id: "sales",
    icon: Users,
    title: "Contact sales",
    body: "Discuss tailored subscription plans and business requirements.",
  },
];

export default function Activate() {
  const navigate = useNavigate();
  const workspace = useActiveMembership();
  const [choice, setChoice] = useState<"code" | "sales">("code");

  function handleContinue() {
    if (choice === "code") navigate("/onboarding/activate/code");
    else window.location.href = "mailto:info@sharedlook.com";
  }

  return (
    <Screen
      top={<StepHeader step={5} onBack={() => navigate(-1)} />}
      footer={
        <Button onClick={handleContinue} className="w-full">
          Continue
        </Button>
      }
    >
      <h1 className="text-display text-ink">Activate your workspace</h1>
      <p className="mt-2 text-body-lg text-body">
        Choose how {workspace?.workspaceName ?? "your company"} will start
        using SharedLook.
      </p>

      <div role="radiogroup" className="mt-6 flex flex-col gap-4">
        {OPTIONS.map((option) => {
          const isSelected = option.id === choice;
          const Icon = option.icon;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => setChoice(option.id)}
              className={cn(
                "flex w-full items-center gap-3.5 rounded-xl border p-4 text-left shadow-card outline-none transition-colors focus-visible:shadow-focus-ring",
                isSelected
                  ? "border-deep-green bg-selected"
                  : "border-line bg-surface",
              )}
            >
              <span
                className={cn(
                  "flex size-11 shrink-0 items-center justify-center rounded-lg",
                  isSelected ? "bg-highlight" : "bg-success-soft",
                )}
              >
                <Icon size={22} strokeWidth={1.75} className="text-ink" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-button text-ink">
                  {option.title}
                </span>
                <span className="mt-0.5 block text-secondary text-grey">
                  {option.body}
                </span>
              </span>
              <span
                aria-hidden
                className={cn(
                  "size-[22px] shrink-0 rounded-full bg-surface",
                  isSelected
                    ? "border-[6px] border-deep-green"
                    : "border border-field",
                )}
              />
            </button>
          );
        })}
      </div>
    </Screen>
  );
}
