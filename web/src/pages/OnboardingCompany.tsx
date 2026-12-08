import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import AuthLayout from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { membershipKey, useAuth } from "@/hooks/use-auth";
import { friendlyRpcError } from "@/lib/auth-errors";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const TRADES = [
  "General contractor",
  "Plumbing",
  "Electrical",
  "HVAC",
  "Roofing",
  "Auto repair",
  "Other",
];

const LABEL_CLASS =
  "mb-1.5 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

export default function OnboardingCompany() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [trade, setTrade] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (user === null) return;
    if (name.trim() === "") {
      setError("Company name is required.");
      return;
    }
    if (trade === null) {
      setError("Pick your trade.");
      return;
    }

    // The full name was collected at sign-up and stored in the user metadata.
    const metaName: unknown = user.user_metadata["full_name"];
    const fullName = typeof metaName === "string" ? metaName : "";

    setSubmitting(true);
    const { error: rpcError } = await supabase.rpc("create_organization", {
      p_name: name.trim(),
      p_trade: trade,
      p_full_name: fullName,
    });

    if (rpcError) {
      setSubmitting(false);
      setError(friendlyRpcError(rpcError));
      return;
    }

    // Refetch before navigating, or the guard still sees "no membership"
    // and bounces back here.
    await queryClient.refetchQueries({ queryKey: membershipKey(user.id) });
    await navigate("/projects", { replace: true });
  }

  return (
    <AuthLayout
      title="Name your company"
      subtitle="This is what your crew and clients will see."
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div>
          <Label htmlFor="companyName" className={LABEL_CLASS}>
            Company name
          </Label>
          <Input
            id="companyName"
            autoComplete="organization"
            className="h-12"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </div>
        <div>
          <p className={LABEL_CLASS}>Trade</p>
          <div className="flex flex-wrap gap-2">
            {TRADES.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setTrade(option)}
                aria-pressed={trade === option}
                className={cn(
                  "min-h-11 rounded-full border px-4 text-sm font-medium",
                  trade === option
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card text-foreground/80",
                )}
              >
                {option}
              </button>
            ))}
          </div>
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
          {submitting ? "Setting up…" : "Create company"}
        </Button>
      </form>
    </AuthLayout>
  );
}
