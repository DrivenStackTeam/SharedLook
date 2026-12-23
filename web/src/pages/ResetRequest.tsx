import { Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { useCooldown } from "@/hooks/use-cooldown";
import { friendlyAuthError } from "@/lib/auth-errors";
import { supabase } from "@/lib/supabase";

// F03 (ask for the email) and F04 (sent) in one page. The sent screen never
// says whether the account exists.
export default function ResetRequest() {
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as { email?: string } | null)?.email ?? "";

  const [email, setEmail] = useState(prefill);
  const [sent, setSent] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [noteError, setNoteError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const cooldown = useCooldown(0);

  async function send(): Promise<boolean> {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset/new`,
    });
    if (error !== null) {
      setNoteError(friendlyAuthError(error));
      return false;
    }
    setNoteError("");
    return true;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (email.trim() === "") {
      setFieldError("Enter your email address.");
      return;
    }
    setFieldError("");
    setSubmitting(true);
    try {
      if (await send()) {
        setSent(true);
        cooldown.restart();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function resend() {
    if (cooldown.running || submitting) return;
    setSubmitting(true);
    try {
      if (await send()) cooldown.restart();
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <Screen
        top={<BackBar onBack={() => setSent(false)} />}
        footer={
          <div className="flex flex-col items-center gap-2.5">
            <Button asChild className="w-full">
              <a href="mailto:">Open email app</a>
            </Button>
            {cooldown.running ? (
              <Button variant="ghost" size="sm" disabled className="w-full">
                Resend link in {cooldown.label}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                disabled={submitting}
                onClick={() => void resend()}
              >
                Resend link
              </Button>
            )}
            <button
              type="button"
              onClick={() => setSent(false)}
              className="mt-1 text-link-sm text-deep-green"
            >
              Use a different email
            </button>
          </div>
        }
      >
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className="flex size-16 items-center justify-center rounded-xl bg-success-soft">
            <Mail size={30} strokeWidth={1.75} className="text-deep-green" />
          </div>
          <h1 className="mt-6 text-display text-ink">Check your email</h1>
          <p className="mt-2 text-body-lg text-body">
            If an account exists for{" "}
            <span className="font-semibold text-ink">{email.trim()}</span>,
            we’ve sent a link to reset your password. The link expires in 60
            minutes.
          </p>
          {noteError !== "" && (
            <Note tone="error" className="mt-5 w-full text-left">
              {noteError}
            </Note>
          )}
        </div>
      </Screen>
    );
  }

  return (
    <Screen
      top={<BackBar onBack={() => navigate("/login")} />}
      footer={
        <Button
          type="submit"
          form="reset-form"
          disabled={submitting}
          className="w-full"
        >
          {submitting ? "Sending…" : "Send reset link"}
        </Button>
      }
    >
      <form id="reset-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <h1 className="text-display text-ink">Reset your password</h1>
        <p className="mt-2 text-body-lg text-body">
          Enter the email address you use for SharedLook. We’ll send you a link
          to choose a new password.
        </p>

        {noteError !== "" && (
          <Note tone="error" className="mt-5">
            {noteError}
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
          error={fieldError}
          className="mt-8"
        />
      </form>
    </Screen>
  );
}
