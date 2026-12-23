import { BUSINESS_ACTIVITIES } from "@sharedlook/shared";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { StepHeader } from "@/components/ui/step-header";
import { membershipsKey, rememberActiveWorkspace, useAuth } from "@/hooks/use-auth";
import { friendlyRpcError } from "@/lib/auth-errors";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

import { useOnboarding } from "./draft";

// F11/F12 — pick what the business does, then create the workspace.
export default function Activities() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { draft } = useOnboarding();

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [otherText, setOtherText] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // A refresh loses the first step's answers; start over there.
  if (draft.companyName === "" || draft.stateCode === null) {
    return <Navigate to="/onboarding/company" replace />;
  }

  function toggle(value: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
    setError("");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (selected.size === 0) {
      setError("Pick at least one business activity.");
      return;
    }

    setSubmitting(true);
    try {
      const other = otherText.trim();
      const { data, error: rpcError } = await supabase.rpc("create_workspace", {
        p_name: draft.companyName,
        p_state: draft.stateCode ?? "",
        p_activities: [...selected],
        ...(selected.has("other") && other !== ""
          ? { p_other: other }
          : {}),
      });
      if (rpcError !== null) {
        setError(friendlyRpcError(rpcError));
        return;
      }
      rememberActiveWorkspace(data);
      await queryClient.invalidateQueries({
        queryKey: membershipsKey(user?.id),
      });
      navigate("/onboarding/activate");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen
      top={<StepHeader step={4} onBack={() => navigate("/onboarding/company")} />}
      footer={
        <Button
          type="submit"
          form="activities-form"
          disabled={submitting}
          className="w-full"
        >
          {submitting ? "Creating workspace…" : "Continue"}
        </Button>
      }
    >
      <form id="activities-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <h1 className="text-display text-ink">What does your business do?</h1>
        <p className="mt-2 text-body-lg text-body">Select all that apply.</p>

        {error !== "" && (
          <Note tone="error" className="mt-5">
            {error}
          </Note>
        )}

        <div className="mt-6 rounded-xl border border-line bg-surface px-4 shadow-card">
          {BUSINESS_ACTIVITIES.map((activity, i) => (
            <label
              key={activity.value}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3.5 py-2.5",
                i > 0 && "border-t border-line",
              )}
            >
              <Checkbox
                checked={selected.has(activity.value)}
                onCheckedChange={() => toggle(activity.value)}
              />
              <span className="text-body-lg text-body">{activity.label}</span>
            </label>
          ))}
        </div>

        {selected.has("other") && (
          <Field
            aria-label="Other business activity"
            value={otherText}
            onChange={(e) => setOtherText(e.target.value)}
            hint="Optional. A few words is enough."
            className="mt-5"
          />
        )}
      </form>
    </Screen>
  );
}
