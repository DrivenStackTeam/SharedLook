import {
  newJobSchema,
  normalizeUsPhone,
  todayIsoDate,
} from "@sharedlook/shared";
import { ArrowLeft, Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { canEditJobs } from "@/hooks/use-jobs";
import { friendlyRpcError } from "@/lib/auth-errors";
import { fieldErrorsOf } from "@/lib/form-errors";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

const LABEL_CLASS =
  "mb-1.5 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

// The generated RPC arg types come out of Supabase as non-null strings, but
// the SQL function takes NULL for the optional columns and stores whatever
// it gets verbatim — '' would land in the database as an empty string.
function orNull(value: string): string {
  return (value === "" ? null : value) as unknown as string;
}

function FieldError({ message }: { message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p role="alert" className="mt-1.5 text-sm font-medium text-destructive">
      {message}
    </p>
  );
}

export default function JobNew() {
  const { membership } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [tasks, setTasks] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const header = (
    <header className="mb-5">
      <Link
        to="/projects"
        className="-ml-1 flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground"
      >
        <ArrowLeft className="size-5" />
        Projects
      </Link>
      <h1 className="text-2xl font-bold text-foreground">New project</h1>
    </header>
  );

  if (membership !== null && !canEditJobs(membership.role)) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        {header}
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          Only owners and office staff can create projects.
        </div>
      </div>
    );
  }

  function setTask(index: number, value: string) {
    setTasks((current) =>
      current.map((task, i) => (i === index ? value : task)),
    );
  }

  function removeTask(index: number) {
    setTasks((current) => current.filter((_, i) => i !== index));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors({});
    setSubmitError(null);
    if (membership === null) return;

    const parsed = newJobSchema.safeParse({
      name,
      address,
      targetDate,
      clientName,
      clientPhone,
      clientEmail,
      tasks,
    });
    if (!parsed.success) {
      setErrors(fieldErrorsOf(parsed.error));
      return;
    }
    const job = parsed.data;

    setSubmitting(true);
    const { data: jobId, error } = await supabase.rpc("create_project", {
      p_organization_id: membership.organizationId,
      p_name: job.name,
      p_address: orNull(job.address),
      p_target_date: job.targetDate,
      p_client_name: job.clientName,
      p_client_phone: normalizeUsPhone(job.clientPhone),
      p_client_email: orNull(job.clientEmail),
      p_tasks: job.tasks,
    });

    if (error) {
      setSubmitting(false);
      setSubmitError(friendlyRpcError(error));
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ["jobs"] });
    await navigate(`/projects/${jobId}`);
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      {header}
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4 rounded-2xl border bg-card p-5 md:p-6"
        noValidate
      >
        <div>
          <Label htmlFor="jobName" className={LABEL_CLASS}>
            Project name
          </Label>
          <Input
            id="jobName"
            className="h-12"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
          <FieldError message={errors["name"]} />
        </div>
        <div>
          <Label htmlFor="jobAddress" className={LABEL_CLASS}>
            Address
          </Label>
          <Input
            id="jobAddress"
            autoComplete="street-address"
            className="h-12"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <FieldError message={errors["address"]} />
        </div>
        <div>
          <Label htmlFor="jobTargetDate" className={LABEL_CLASS}>
            Target date
          </Label>
          <Input
            id="jobTargetDate"
            type="date"
            min={todayIsoDate()}
            className="h-12"
            value={targetDate}
            onChange={(event) => setTargetDate(event.target.value)}
            required
          />
          <FieldError message={errors["targetDate"]} />
        </div>
        <div>
          <Label htmlFor="clientName" className={LABEL_CLASS}>
            Client name
          </Label>
          <Input
            id="clientName"
            autoComplete="name"
            className="h-12"
            value={clientName}
            onChange={(event) => setClientName(event.target.value)}
            required
          />
          <FieldError message={errors["clientName"]} />
        </div>
        <div>
          <Label htmlFor="clientPhone" className={LABEL_CLASS}>
            Client phone
          </Label>
          <Input
            id="clientPhone"
            type="tel"
            autoComplete="tel"
            placeholder="(555) 123-4567"
            className="h-12"
            value={clientPhone}
            onChange={(event) => setClientPhone(event.target.value)}
            required
          />
          <FieldError message={errors["clientPhone"]} />
        </div>
        <div>
          <Label htmlFor="clientEmail" className={LABEL_CLASS}>
            Client email (optional)
          </Label>
          <Input
            id="clientEmail"
            type="email"
            autoComplete="email"
            className="h-12"
            value={clientEmail}
            onChange={(event) => setClientEmail(event.target.value)}
          />
          <FieldError message={errors["clientEmail"]} />
        </div>
        <div>
          <p className={LABEL_CLASS}>Starting tasks</p>
          <div className="flex flex-col gap-2">
            {tasks.map((task, index) => (
              <div key={index}>
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={`Task ${String(index + 1)}`}
                    className="h-12"
                    value={task}
                    onChange={(event) => setTask(index, event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-lg"
                    aria-label={`Remove task ${String(index + 1)}`}
                    onClick={() => removeTask(index)}
                  >
                    <X className="size-5" />
                  </Button>
                </div>
                <FieldError message={errors[`tasks.${String(index)}`]} />
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              className="min-h-11 gap-1.5 self-start rounded-full px-4"
              disabled={tasks.length >= 30}
              onClick={() => setTasks((current) => [...current, ""])}
            >
              <Plus className="size-4" />
              Add task
            </Button>
            <FieldError message={errors["tasks"]} />
          </div>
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
          {submitting ? "Creating…" : "Create project"}
        </Button>
      </form>
    </div>
  );
}
