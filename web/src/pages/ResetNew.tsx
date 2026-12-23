import { CircleCheck, Clock } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import {
  PasswordChecklist,
  PasswordField,
  passwordMeetsRules,
} from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { signOut, useAuth } from "@/hooks/use-auth";
import { friendlyAuthError } from "@/lib/auth-errors";
import { supabase } from "@/lib/supabase";

// The password-reset landing page (F05). The emailed link signs the visitor
// in with a short-lived recovery session; updating the password then signs
// every session out (F06). A used or stale link has no session: F67.
export default function ResetNew() {
  const navigate = useNavigate();
  const { user, isLoading } = useAuth();

  // The link's failure comes back in the URL fragment
  // (#error=access_denied&error_code=otp_expired).
  const [linkFailed] = useState(() =>
    window.location.hash.includes("error"),
  );
  // The recovery session arrives moments after load while the client
  // processes the URL fragment; give it a beat before declaring the link dead.
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setGraceOver(true), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const [password, setPassword] = useState("");
  const [showPasswordErrors, setShowPasswordErrors] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [updated, setUpdated] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const ok = passwordMeetsRules(password);
    setShowPasswordErrors(!ok);
    if (!ok) return;

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error !== null) {
        setNoteError(friendlyAuthError(error));
        return;
      }
      // Sign out everywhere: the fresh password is now the only way in.
      await signOut();
      setUpdated(true);
    } finally {
      setSubmitting(false);
    }
  }

  if (updated) {
    return (
      <Screen
        footer={
          <Button asChild className="w-full">
            <Link to="/login">Sign in</Link>
          </Button>
        }
      >
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className="flex size-16 items-center justify-center rounded-xl bg-success-soft">
            <CircleCheck
              size={32}
              strokeWidth={1.75}
              className="text-deep-green"
            />
          </div>
          <h1 className="mt-6 text-display text-ink">Password updated</h1>
          <p className="mt-2 text-body-lg text-body">
            Your password has been changed, and other devices have been signed
            out for your security.
          </p>
        </div>
      </Screen>
    );
  }

  if (user !== null) {
    return (
      <Screen
        top={<BackBar onBack={() => navigate("/login")} />}
        footer={
          <Button
            type="submit"
            form="new-password-form"
            disabled={submitting}
            className="w-full"
          >
            {submitting ? "Updating…" : "Update password"}
          </Button>
        }
      >
        <form
          id="new-password-form"
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
        >
          <h1 className="text-display text-ink">Choose a new password</h1>
          <p className="mt-2 text-body-lg text-body">For {user.email}</p>

          {noteError !== "" && (
            <Note tone="error" className="mt-5">
              {noteError}
            </Note>
          )}

          <PasswordField
            label="New password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-6"
          />
          <div className="mt-3">
            <PasswordChecklist
              value={password}
              showErrors={showPasswordErrors}
            />
          </div>
        </form>
      </Screen>
    );
  }

  if (linkFailed || (graceOver && !isLoading)) {
    return (
      <Screen
        top={<BackBar onBack={() => navigate("/login")} />}
        footer={
          <div className="flex flex-col gap-2.5">
            <Button asChild className="w-full">
              <Link to="/reset">Send a new link</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="w-full">
              <Link to="/login">Back to sign in</Link>
            </Button>
          </div>
        }
      >
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className="flex size-16 items-center justify-center rounded-xl bg-warning-soft">
            <Clock
              size={28}
              strokeWidth={1.75}
              className="text-warning-text"
            />
          </div>
          <h1 className="mt-6 text-display text-ink">This link has expired</h1>
          <p className="mt-2 text-body-lg text-body">
            Password reset links work for 60 minutes and can only be used once.
            Request a new one and we’ll email it right away.
          </p>
        </div>
      </Screen>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-app">
      <p className="text-label text-grey">SharedLook…</p>
    </main>
  );
}
