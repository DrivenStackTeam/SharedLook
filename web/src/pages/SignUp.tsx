import { useState, type FormEvent } from "react";
import { Link } from "react-router";

import AuthLayout from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyAuthError } from "@/lib/auth-errors";
import { supabase } from "@/lib/supabase";

const LABEL_CLASS =
  "mb-1.5 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

export default function SignUp() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (fullName.trim() === "") {
      setError("Tell us your name.");
      return;
    }
    if (password.length < 8) {
      setError("Use a password of at least 8 characters.");
      return;
    }

    setSubmitting(true);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim() } },
    });
    setSubmitting(false);

    if (signUpError) {
      setError(friendlyAuthError(signUpError));
      return;
    }
    if (!data.session) {
      // Only happens if email confirmation is turned on in Supabase.
      setNotice("Account created. Confirm your email, then log in.");
    }
    // With a session, the auth listener updates the cache and the route
    // guard moves straight on to company setup.
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="You'll name your company in the next step."
      footer={
        <>
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-semibold text-foreground underline underline-offset-4"
          >
            Log in
          </Link>
        </>
      }
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div>
          <Label htmlFor="fullName" className={LABEL_CLASS}>
            Full name
          </Label>
          <Input
            id="fullName"
            autoComplete="name"
            className="h-12"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            required
          />
        </div>
        <div>
          <Label htmlFor="email" className={LABEL_CLASS}>
            Email
          </Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            className="h-12"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>
        <div>
          <Label htmlFor="password" className={LABEL_CLASS}>
            Password
          </Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            className="h-12"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            required
          />
          <p className="mt-1.5 text-xs text-muted-foreground">
            At least 8 characters.
          </p>
        </div>
        {error !== null && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        {notice !== null && (
          <p role="status" className="text-sm font-medium text-foreground">
            {notice}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          disabled={submitting}
          className="h-13 w-full rounded-full text-base font-semibold"
        >
          {submitting ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthLayout>
  );
}
