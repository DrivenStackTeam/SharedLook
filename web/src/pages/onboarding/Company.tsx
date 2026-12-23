import { Building2, ChevronDown, Info } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { StatePicker } from "@/components/ui/state-picker";
import { StepHeader } from "@/components/ui/step-header";

import { useOnboarding } from "./draft";

// F09/F10 — company details with the US state picker. Country is fixed to
// the United States for now (the only states create_workspace accepts).
export default function Company() {
  const navigate = useNavigate();
  const { draft, setDraft } = useOnboarding();

  const [name, setName] = useState(draft.companyName);
  const [stateCode, setStateCode] = useState<string | null>(draft.stateCode);
  const [nameError, setNameError] = useState("");
  const [stateError, setStateError] = useState("");

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const missingName = name.trim() === "";
    const missingState = stateCode === null;
    setNameError(missingName ? "Enter your company name." : "");
    setStateError(missingState ? "Pick a US state." : "");
    if (missingName || missingState) return;

    setDraft({ companyName: name.trim(), stateCode });
    navigate("/onboarding/activities");
  }

  return (
    <Screen
      top={<StepHeader step={3} onBack={() => navigate(-1)} />}
      footer={
        <Button type="submit" form="company-form" className="w-full">
          Continue
        </Button>
      }
    >
      <form id="company-form" onSubmit={handleSubmit} noValidate>
        <h1 className="text-display text-ink">Company details</h1>
        <p className="mt-2 text-body-lg text-body">
          Tell us about your company. You can change this later.
        </p>

        <Field
          label="Company name"
          autoComplete="organization"
          leadingIcon={<Building2 strokeWidth={1.75} />}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
          className="mt-7"
        />

        <div className="mt-5 flex w-full flex-col gap-1.5">
          <span className="text-label text-ink">Country</span>
          <div
            aria-disabled
            className="flex h-[52px] items-center gap-3 rounded-lg border border-field bg-surface px-4"
          >
            <span className="min-w-0 flex-1 text-[16px] leading-6 text-ink">
              United States
            </span>
            <ChevronDown
              size={22}
              strokeWidth={1.75}
              className="shrink-0 text-grey"
            />
          </div>
        </div>

        <div className="mt-5">
          <StatePicker
            value={stateCode}
            onChange={(code) => {
              setStateCode(code);
              setStateError("");
            }}
            error={stateError}
          />
        </div>

        <div className="mt-8 flex items-start gap-2.5 rounded-lg bg-neutral-soft px-3.5 py-3 text-body">
          <Info size={18} strokeWidth={1.75} className="mt-px shrink-0" />
          <p className="min-w-0 flex-1 text-secondary">
            Does your company already use SharedLook? Ask your workspace owner
            to invite you, then accept the invitation.
          </p>
        </div>
      </form>
    </Screen>
  );
}
