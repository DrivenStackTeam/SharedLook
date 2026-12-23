import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  PasswordChecklist,
  PasswordField,
  passwordMeetsRules,
} from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { StepHeader } from "@/components/ui/step-header";
import { friendlyAuthError } from "@/lib/auth-errors";
import { config } from "@/lib/config";
import { supabase } from "@/lib/supabase";

export default function SignUp() {
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showPasswordErrors, setShowPasswordErrors] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const next: Record<string, string> = {};
    if (firstName.trim() === "") next["firstName"] = "Enter your first name.";
    if (lastName.trim() === "") next["lastName"] = "Enter your last name.";
    if (email.trim() === "") next["email"] = "Enter your email address.";
    if (!agreed) {
      next["terms"] =
        "Agree to the Terms of Service and Privacy Policy to continue.";
    }
    const passwordOk = passwordMeetsRules(password);
    setShowPasswordErrors(!passwordOk);
    setErrors(next);
    setNoteError("");
    if (Object.keys(next).length > 0 || !passwordOk) return;

    setSubmitting(true);
    try {
      const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: `${window.location.origin}/`,
        },
      });
      if (error !== null) {
        setNoteError(friendlyAuthError(error));
        return;
      }
      sessionStorage.setItem("sharedlook.pending-email", email.trim());
      navigate("/verify", { state: { email: email.trim() } });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen
      top={<StepHeader step={1} onBack={() => navigate("/login")} />}
      footer={
        <div className="flex flex-col gap-4">
          <Button
            type="submit"
            form="signup-form"
            disabled={submitting}
            className="w-full"
          >
            {submitting ? "Creating account…" : "Create account"}
          </Button>
          <p className="text-center text-secondary text-grey">
            Already have an account?{" "}
            <Link to="/login" className="text-link-sm text-deep-green">
              Sign in
            </Link>
          </p>
        </div>
      }
    >
      <form id="signup-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <h1 className="text-display text-ink">Create your account</h1>
        <p className="mt-2 text-body-lg text-body">
          One login for all your workspaces.
        </p>

        {noteError !== "" && (
          <Note tone="error" className="mt-5">
            {noteError}
          </Note>
        )}

        <div className="mt-6 grid grid-cols-2 gap-3">
          <Field
            label="First name"
            autoComplete="given-name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            error={errors["firstName"]}
          />
          <Field
            label="Last name"
            autoComplete="family-name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            error={errors["lastName"]}
          />
        </div>
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors["email"]}
          className="mt-5"
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-5"
        />
        <div className="mt-3">
          <PasswordChecklist value={password} showErrors={showPasswordErrors} />
        </div>

        <label className="mt-6 flex items-start gap-3">
          <Checkbox
            checked={agreed}
            onCheckedChange={(checked) => setAgreed(checked === true)}
            aria-invalid={errors["terms"] !== undefined}
          />
          <span className="text-secondary text-body">
            I agree to the{" "}
            <a
              href={config.termsUrl}
              target="_blank"
              rel="noreferrer"
              className="text-link-sm text-deep-green underline"
            >
              Terms of Service
            </a>{" "}
            and acknowledge the{" "}
            <a
              href={config.privacyUrl}
              target="_blank"
              rel="noreferrer"
              className="text-link-sm text-deep-green underline"
            >
              Privacy Policy
            </a>
            .
          </span>
        </label>
        {errors["terms"] !== undefined && (
          <p className="mt-2 text-caption text-error">{errors["terms"]}</p>
        )}
      </form>
    </Screen>
  );
}
