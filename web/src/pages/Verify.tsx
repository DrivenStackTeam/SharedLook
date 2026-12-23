import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/code-input";
import { StepHeader } from "@/components/ui/step-header";
import { useAuth } from "@/hooks/use-auth";
import { useCooldown } from "@/hooks/use-cooldown";
import { supabase } from "@/lib/supabase";

// F08: enter the 6-digit code from the confirmation email. Works without a
// session — sign-up sends the code before the first sign-in. Verifying signs
// the person in, and the router takes them onward to onboarding.
export default function Verify() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const stateEmail = (location.state as { email?: string } | null)?.email;
  const email =
    stateEmail ??
    sessionStorage.getItem("sharedlook.pending-email") ??
    user?.email ??
    null;

  const [code, setCode] = useState("");
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const cooldown = useCooldown(60);

  if (email === null) return <Navigate to="/signup" replace />;

  async function submit(fullCode: string) {
    if (checking || email === null) return;
    setChecking(true);
    try {
      const { error } = await supabase.auth.verifyOtp({
        email,
        token: fullCode,
        type: "signup",
      });
      if (error !== null) {
        setFailed(true);
        setCode("");
        return;
      }
      sessionStorage.removeItem("sharedlook.pending-email");
      navigate("/", { replace: true });
    } finally {
      setChecking(false);
    }
  }

  function handleChange(next: string) {
    setCode(next);
    if (failed && next !== "") setFailed(false);
    if (next.length === 6) void submit(next);
  }

  async function resend() {
    if (cooldown.running || email === null) return;
    cooldown.restart();
    await supabase.auth.resend({ type: "signup", email });
  }

  return (
    <Screen
      top={<StepHeader step={2} onBack={() => navigate("/signup")} />}
      footer={
        <Button asChild variant="secondary" className="w-full">
          <a href="mailto:">Open email app</a>
        </Button>
      }
    >
      <h1 className="text-display text-ink">Check your email</h1>
      <p className="mt-2 text-body-lg text-body">
        Enter the 6-digit code we sent to{" "}
        <span className="font-semibold text-ink">{email}</span>.
      </p>

      <div className="mt-8">
        <CodeInput
          value={code}
          onChange={handleChange}
          error={failed}
          disabled={checking}
        />
      </div>

      {failed ? (
        <p className="mt-3 flex items-start gap-1.5 text-[13px] leading-[18px] font-medium text-error">
          <CircleAlert size={16} strokeWidth={2} className="mt-px shrink-0" />
          That code isn’t right. Check the latest email and try again.
        </p>
      ) : (
        <p className="mt-4 text-caption text-grey">
          You can also tap the link in the email. If this email already has an
          account, we’ll send a sign-in link instead.
        </p>
      )}

      <div className="mt-8">
        {cooldown.running ? (
          <p className="text-label text-grey">
            Resend code in {cooldown.label}
          </p>
        ) : (
          <button
            type="button"
            onClick={() => void resend()}
            className="text-button text-deep-green"
          >
            Resend code
          </button>
        )}
      </div>
      {failed && (
        <p className="mt-2 text-secondary text-grey">
          Codes expire after 10 minutes.
        </p>
      )}

      <p className="mt-4 text-secondary text-grey">
        Wrong email?{" "}
        <Link to="/signup" className="text-link-sm text-deep-green">
          Change it
        </Link>
      </p>
    </Screen>
  );
}
