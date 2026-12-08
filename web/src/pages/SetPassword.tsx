import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import AuthLayout from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { completePasswordChange } from "@/hooks/use-auth";
import { friendlyAuthError } from "@/lib/auth-errors";

const LABEL_CLASS =
  "mb-1.5 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

export default function SetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The passwords don't match.");
      return;
    }

    setSubmitting(true);
    try {
      await completePasswordChange(password);
    } catch (cause) {
      setSubmitting(false);
      setError(friendlyAuthError(cause));
      return;
    }
    await navigate("/projects", { replace: true });
  }

  return (
    <AuthLayout
      title="Choose your password"
      subtitle="It replaces the temporary one you logged in with."
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div>
          <Label htmlFor="newPassword" className={LABEL_CLASS}>
            New password
          </Label>
          <Input
            id="newPassword"
            type="password"
            autoComplete="new-password"
            className="h-12"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={8}
          />
        </div>
        <div>
          <Label htmlFor="confirmPassword" className={LABEL_CLASS}>
            Type it again
          </Label>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            className="h-12"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            required
            minLength={8}
          />
        </div>
        {error !== null && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          disabled={submitting}
          className="h-13 w-full rounded-full text-base font-semibold"
        >
          {submitting ? "Saving…" : "Save password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
