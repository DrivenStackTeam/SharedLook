import { newTeammateSchema, type TeammateCreated } from "@sharedlook/shared";
import { Check, Copy } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { addTeammate, useTeam } from "@/hooks/use-team";
import { ApiError } from "@/lib/api";
import { GENERIC_MESSAGE } from "@/lib/auth-errors";
import { fieldErrorsOf } from "@/lib/form-errors";
import { cn } from "@/lib/utils";

const LABEL_CLASS =
  "mb-1.5 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

const ROLES = [
  {
    value: "office",
    label: "Office",
    description: "Can create and edit projects.",
  },
  {
    value: "crew",
    label: "Crew",
    description: "Can view projects and their tasks.",
  },
] as const;

function FieldError({ message }: { message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p role="alert" className="mt-1.5 text-sm font-medium text-destructive">
      {message}
    </p>
  );
}

export default function Team() {
  const { membership } = useAuth();
  const team = useTeam(membership?.organizationId);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-foreground">Team</h1>
        <p className="text-sm text-muted-foreground">
          The people in your company.
        </p>
      </header>

      {team.isPending ? (
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading…
        </div>
      ) : team.isError ? (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          <p>Couldn't load your team.</p>
          <Button
            variant="outline"
            className="mt-3 min-h-11 rounded-full px-4"
            onClick={() => void team.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : (
        <div className="rounded-2xl border bg-card">
          <ul className="divide-y">
            {team.data.map((member) => (
              <li
                key={member.id}
                className="flex items-center justify-between gap-3 p-4"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {member.fullName ?? member.email ?? "—"}
                  </p>
                  {member.email !== null && (
                    <p className="truncate text-sm text-muted-foreground">
                      {member.email}
                    </p>
                  )}
                </div>
                <span className="shrink-0 rounded-full border px-3 py-1 text-xs font-medium capitalize text-foreground/80">
                  {member.role}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {membership !== null && membership.role === "owner" && (
        <AddTeammate organizationId={membership.organizationId} />
      )}
    </div>
  );
}

function AddTeammate({ organizationId }: { organizationId: string }) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"office" | "crew" | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The credentials live only in this state: once dismissed by the next
  // submit or by leaving the page, they are gone for good.
  const [created, setCreated] = useState<TeammateCreated | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors({});
    setSubmitError(null);
    setCreated(null);
    setCopied(false);

    const parsed = newTeammateSchema.safeParse({
      organizationId,
      fullName,
      email,
      role: role ?? "",
    });
    if (!parsed.success) {
      setErrors(fieldErrorsOf(parsed.error));
      return;
    }

    setSubmitting(true);
    try {
      const result = await addTeammate(parsed.data);
      setCreated(result);
      setFullName("");
      setEmail("");
      setRole(null);
    } catch (cause) {
      setSubmitError(
        cause instanceof ApiError ? cause.message : GENERIC_MESSAGE,
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function copyCredentials() {
    if (created === null) return;
    try {
      await navigator.clipboard.writeText(
        `${created.email}\n${created.temporaryPassword}`,
      );
      setCopied(true);
    } catch {
      // Clipboard access needs HTTPS or localhost; the credentials stay
      // visible on screen to copy by hand.
    }
  }

  return (
    <section className="mt-6">
      {created !== null && (
        <div className="mb-4 rounded-2xl border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">
            Teammate added
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Share this with them. It won't be shown again.
          </p>
          <div className="mt-3 rounded-xl border bg-background p-4 font-mono text-sm">
            <p className="truncate">{created.email}</p>
            <p className="mt-1 text-lg font-semibold tracking-wider">
              {created.temporaryPassword}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="mt-3 min-h-11 gap-1.5 rounded-full px-4"
            onClick={() => void copyCredentials()}
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      )}

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4 rounded-2xl border bg-card p-5 md:p-6"
        noValidate
      >
        <h2 className="text-base font-bold text-foreground">Add teammate</h2>
        <div>
          <Label htmlFor="teammateName" className={LABEL_CLASS}>
            Full name
          </Label>
          <Input
            id="teammateName"
            autoComplete="off"
            className="h-12"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            required
          />
          <FieldError message={errors["fullName"]} />
        </div>
        <div>
          <Label htmlFor="teammateEmail" className={LABEL_CLASS}>
            Email
          </Label>
          <Input
            id="teammateEmail"
            type="email"
            autoComplete="off"
            className="h-12"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <FieldError message={errors["email"]} />
        </div>
        <div>
          <p className={LABEL_CLASS}>Role</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLES.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setRole(option.value)}
                aria-pressed={role === option.value}
                className={cn(
                  "rounded-2xl border p-4 text-left",
                  role === option.value
                    ? "border-primary bg-primary/5"
                    : "bg-card",
                )}
              >
                <p className="text-sm font-semibold text-foreground">
                  {option.label}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {option.description}
                </p>
              </button>
            ))}
          </div>
          <FieldError message={errors["role"]} />
        </div>
        {submitError !== null && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {submitError}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          disabled={submitting}
          className="h-13 w-full rounded-full text-base font-semibold"
        >
          {submitting ? "Adding…" : "Add teammate"}
        </Button>
      </form>
    </section>
  );
}
