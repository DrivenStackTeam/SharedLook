import { useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { StepHeader } from "@/components/ui/step-header";
import { membershipsKey, useActiveMembership, useAuth } from "@/hooks/use-auth";
import { ApiError, apiPost } from "@/lib/api";
import { GENERIC_MESSAGE } from "@/lib/auth-errors";

// F70 — every rejected code gets this one message, whatever the reason.
const INVALID_CODE_MESSAGE =
  "This code isn’t valid or has already been used. Check the code or ask your SharedLook contact.";

export default function ActivateCode() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const workspace = useActiveMembership();

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (workspace === null) return;
    if (code.trim() === "") {
      setError("Enter your activation code.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await apiPost(`/workspaces/${workspace.workspaceId}/activate`, {
        code: code.trim(),
      });
      // The workspace just switched to active; routing reads memberships.
      await queryClient.invalidateQueries({
        queryKey: membershipsKey(user?.id),
      });
      navigate("/onboarding/ready");
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) {
        setError(INVALID_CODE_MESSAGE);
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(GENERIC_MESSAGE);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen
      top={<StepHeader step={5} onBack={() => navigate("/onboarding/activate")} />}
      footer={
        <Button
          type="submit"
          form="activate-code-form"
          className="w-full"
          disabled={submitting}
        >
          {submitting ? "Activating…" : "Activate workspace"}
        </Button>
      }
    >
      <h1 className="text-display text-ink">Enter your activation code</h1>
      <p className="mt-2 text-body-lg text-body">
        You’ll find it in the email from your SharedLook contact.
      </p>

      <form
        id="activate-code-form"
        className="mt-6"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
      >
        <Field
          label="Activation code"
          leadingIcon={<KeyRound size={22} strokeWidth={1.75} />}
          placeholder="SLK-XXXX-XXXX-XXXX"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          error={error ?? undefined}
        />
      </form>
    </Screen>
  );
}
