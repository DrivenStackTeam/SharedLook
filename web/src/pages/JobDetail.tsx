import { jobTaskSchema } from "@sharedlook/shared";
import { ArrowLeft, MapPin, Phone, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/hooks/use-auth";
import { addTask, canEditJobs, setTaskDone, useJob } from "@/hooks/use-jobs";
import { friendlyRpcError } from "@/lib/auth-errors";
import { formatDate, formatPhone, telHref } from "@/lib/format";
import { cn } from "@/lib/utils";

const CARD_LABEL_CLASS =
  "text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

function BackLink() {
  return (
    <Link
      to="/jobs"
      className="-ml-1 flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground"
    >
      <ArrowLeft className="size-5" />
      Jobs
    </Link>
  );
}

export default function JobDetail() {
  const { id } = useParams();
  const { membership } = useAuth();
  const canEdit = canEditJobs(membership?.role);
  const jobQuery = useJob(id);
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  if (jobQuery.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Loading job…
        </div>
      </div>
    );
  }

  if (jobQuery.isError) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink />
        <div className="mt-3 flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn't load this job — check your connection and try again.
          </p>
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5"
            onClick={() => void jobQuery.refetch()}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const job = jobQuery.data;
  if (job === null) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Job not found.
        </div>
      </div>
    );
  }

  const done = job.tasks.filter((task) => task.status === "done").length;
  const total = job.tasks.length;

  async function handleToggle(taskId: string, nowDone: boolean) {
    setTaskError(null);
    setSavingTaskId(taskId);
    try {
      await setTaskDone(taskId, nowDone);
    } catch (error) {
      setTaskError(friendlyRpcError(error));
    }
    setSavingTaskId(null);
  }

  async function handleAddTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (job === null || membership === null) return;
    const parsed = jobTaskSchema.safeParse(newTaskTitle);
    if (!parsed.success) {
      setAddError(parsed.error.issues[0]?.message ?? "Type a task first.");
      return;
    }
    setAddError(null);
    setAdding(true);
    try {
      const maxPosition = Math.max(
        0,
        ...job.tasks.map((task) => task.position ?? 0),
      );
      await addTask({
        organizationId: membership.organizationId,
        projectId: job.id,
        title: parsed.data,
        position: maxPosition + 1,
      });
      setNewTaskTitle("");
    } catch (error) {
      setAddError(friendlyRpcError(error));
    }
    setAdding(false);
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5">
        <BackLink />
        <h1 className="text-2xl font-bold text-foreground">{job.name}</h1>
        {job.address !== null && (
          <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            {job.address}
          </p>
        )}
      </header>

      <div className="mb-4 rounded-2xl border bg-card p-4">
        <p className={CARD_LABEL_CLASS}>Client</p>
        {job.clientName !== null && (
          <p className="mt-1.5 font-semibold text-foreground">
            {job.clientName}
          </p>
        )}
        {job.clientPhone !== null && (
          <a
            href={telHref(job.clientPhone)}
            className="mt-1 flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4"
          >
            <Phone className="size-3.5 shrink-0" aria-hidden="true" />
            {formatPhone(job.clientPhone)}
          </a>
        )}
        {job.clientEmail !== null && (
          <p className="text-sm text-muted-foreground">{job.clientEmail}</p>
        )}
        {job.targetDate !== null && (
          <p className="mt-2 border-t pt-2 text-sm text-muted-foreground">
            Target date{" "}
            <span className="font-medium text-foreground">
              {formatDate(job.targetDate)}
            </span>
          </p>
        )}
      </div>

      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className={CARD_LABEL_CLASS}>Tasks</h2>
          {total > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {done} of {total} done
            </span>
          )}
        </div>
        {total > 0 && (
          <Progress value={(done / total) * 100} className="mb-3 h-1.5" />
        )}
        {taskError !== null && (
          <p role="alert" className="mb-2 text-sm font-medium text-destructive">
            {taskError}
          </p>
        )}
        {total === 0 ? (
          <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
            No tasks on this job yet.
          </div>
        ) : (
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
            {job.tasks.map((task) => (
              <TaskRow
                key={task.id}
                title={task.title}
                done={task.status === "done"}
                canEdit={canEdit}
                saving={savingTaskId === task.id}
                onToggle={(nowDone) => void handleToggle(task.id, nowDone)}
              />
            ))}
          </ul>
        )}
        {canEdit && (
          <form
            onSubmit={(event) => void handleAddTask(event)}
            className="mt-3"
            noValidate
          >
            <div className="flex items-center gap-2">
              <Input
                aria-label="New task"
                placeholder="Add a task…"
                className="h-12"
                value={newTaskTitle}
                onChange={(event) => setNewTaskTitle(event.target.value)}
              />
              <Button
                type="submit"
                variant="outline"
                disabled={adding}
                className="min-h-12 gap-1.5 rounded-full px-4"
              >
                <Plus className="size-4" />
                Add
              </Button>
            </div>
            {addError !== null && (
              <p
                role="alert"
                className="mt-1.5 text-sm font-medium text-destructive"
              >
                {addError}
              </p>
            )}
          </form>
        )}
      </section>
    </div>
  );
}

function TaskRow({
  title,
  done,
  canEdit,
  saving,
  onToggle,
}: {
  title: string;
  done: boolean;
  canEdit: boolean;
  saving: boolean;
  onToggle: (nowDone: boolean) => void;
}) {
  return (
    <li className="flex min-h-12 items-center gap-3 p-3.5">
      {canEdit && (
        <Checkbox
          checked={done}
          disabled={saving}
          onCheckedChange={(checked) => onToggle(checked === true)}
          className="size-5"
          aria-label={`Mark "${title}" ${done ? "not done" : "done"}`}
        />
      )}
      <p
        className={cn(
          "min-w-0 flex-1 text-sm font-medium text-foreground",
          done && "text-muted-foreground line-through",
        )}
      >
        {title}
      </p>
    </li>
  );
}
