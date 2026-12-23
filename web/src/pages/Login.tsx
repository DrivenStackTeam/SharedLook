import { Lock, Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { LogoLockup } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Field, PasswordField } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { friendlyAuthError } from "@/lib/auth-errors";
import { supabase } from "@/lib/supabase";

const TOO_MANY_MESSAGE =
  "Too many attempts. For your security, sign-in is paused for 15 minutes. You can reset your password now.";

function codeOf(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error as { code?: unknown };
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export default function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [noteError, setNoteError] = useState("");
  const [tooMany, setTooMany] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    if (tooMany) {
      navigate("/reset", { state: { email } });
      return;
    }

    const missingEmail = email.trim() === "";
    const missingPassword = password === "";
    setEmailError(missingEmail ? "Enter your email address." : "");
    setPasswordError(missingPassword ? "Enter your password." : "");
    setNoteError("");
    if (missingEmail || missingPassword) return;

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error !== null) {
        const code = codeOf(error);
        if (code === "email_not_confirmed") {
          sessionStorage.setItem("sharedlook.pending-email", email.trim());
          navigate("/verify", { state: { email: email.trim() } });
          return;
        }
        if (code === "over_request_rate_limit") {
          setTooMany(true);
          return;
        }
        setNoteError(friendlyAuthError(error));
        return;
      }
      navigate("/", { replace: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen
      footer={
        <div className="flex flex-col gap-4">
          <Button asChild variant="secondary" className="w-full">
            <Link to="/signup">Create an account</Link>
          </Button>
          <p className="text-center text-secondary text-grey">
            Have an invitation?{" "}
            <Link to="/invite" className="text-link-sm text-deep-green">
              Accept invitation
            </Link>
          </p>
        </div>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} noValidate>
        <LogoLockup className="mt-6" />
        <h1 className="mt-11 text-display text-ink">Sign in</h1>

        {noteError !== "" && (
          <Note tone="error" className="mt-6">
            {noteError}
          </Note>
        )}
        {tooMany && (
          <Note tone="warning" className="mt-6">
            {TOO_MANY_MESSAGE}
          </Note>
        )}

        <Field
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          leadingIcon={<Mail strokeWidth={1.75} />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailError}
          className="mt-8"
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          placeholder="Enter your password"
          leadingIcon={<Lock strokeWidth={1.75} />}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={passwordError}
          className="mt-6"
        />

        <div className="mt-4 flex justify-end">
          <Link to="/reset" className="text-link-sm text-deep-green">
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          disabled={submitting}
          className="mt-6 w-full"
        >
          {tooMany ? "Reset password" : submitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </Screen>
  );
}
