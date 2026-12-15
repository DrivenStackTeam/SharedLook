import { jobTaskSchema } from "@sharedlook/shared";
import {
  ArrowLeft,
  Check,
  Copy,
  Link2,
  MapPin,
  Mic,
  Phone,
  Plus,
  RotateCcw,
  Share2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { useActivity } from "@/hooks/use-activity";
import { useAuth } from "@/hooks/use-auth";
import { useCaptures, type CaptureListItem } from "@/hooks/use-captures";
import {
  createClientLink,
  markClientMessagesRead,
  resetClientLink,
  useClientLink,
  useClientMessages,
} from "@/hooks/use-client-link";
import { expenseTotals, useExpenses } from "@/hooks/use-expenses";
import {
  addTask,
  assignTask,
  canEditJobs,
  setTaskDone,
  useJob,
} from "@/hooks/use-jobs";
import { useTeam, type TeamMember } from "@/hooks/use-team";
import { friendlyRpcError } from "@/lib/auth-errors";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatPhone,
  telHref,
} from "@/lib/format";
import { markTasksSeen } from "@/lib/seen-tasks";
import { cn } from "@/lib/utils";

const CARD_LABEL_CLASS =
  "text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

function BackLink() {
  return (
    <Link
      to="/projects"
      className="-ml-1 flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground"
    >
      <ArrowLeft className="size-5" />
      Projects
    </Link>
  );
}

export default function JobDetail() {
  const { id } = useParams();
  const { user, membership } = useAuth();
  const canEdit = canEditJobs(membership?.role);
  const jobQuery = useJob(id);
  const teamQuery = useTeam(membership?.organizationId);
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [assigningTaskId, setAssigningTaskId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Opening the project is what makes its tasks "seen": the Projects list
  // badges whatever was assigned since this ran last (crew only).
  const userId = user?.id;
  const jobData = jobQuery.data;
  useEffect(() => {
    if (canEdit || userId === undefined || jobData == null) return;
    markTasksSeen(
      userId,
      jobData.id,
      jobData.tasks.map((task) => task.id),
    );
  }, [canEdit, userId, jobData]);

  if (jobQuery.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Loading project…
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
            Couldn't load this project — check your connection and try again.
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
          Project not found.
        </div>
      </div>
    );
  }

  const done = job.tasks.filter((task) => task.status === "done").length;
  const total = job.tasks.length;
  const unassignedOpen = job.tasks.filter(
    (task) => task.assigneeId === null && task.status !== "done",
  ).length;
  const team = teamQuery.data ?? [];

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

  async function handleAssign(taskId: string, assigneeId: string | null) {
    setTaskError(null);
    setAssigningTaskId(taskId);
    try {
      await assignTask(taskId, assigneeId);
    } catch (error) {
      setTaskError(friendlyRpcError(error));
    }
    setAssigningTaskId(null);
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

      {/* The private homeowner link. Owner/office only; crew never see it
          and RLS would hand them nothing anyway. */}
      {canEdit && (
        <ClientLinkCard
          jobId={job.id}
          organizationId={job.organizationId}
          jobName={job.name}
          clientName={job.clientName}
        />
      )}

      {/* Every role sends updates — crew most of all. */}
      <Button
        asChild
        size="lg"
        className="mb-5 h-14 w-full gap-2 rounded-full text-base font-semibold"
      >
        <Link to={`/projects/${job.id}/capture`}>
          <Mic className="size-5" aria-hidden="true" />
          New update
        </Link>
      </Button>

      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className={CARD_LABEL_CLASS}>
              {canEdit ? "Tasks" : "Your tasks"}
            </h2>
            {canEdit && unassignedOpen > 0 && (
              <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-400">
                {unassignedOpen} unassigned
              </span>
            )}
          </div>
          {total > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {done} of {total} done
            </span>
          )}
        </div>
        {canEdit && unassignedOpen > 0 && (
          <p className="mb-2 text-xs text-muted-foreground">
            Crew only see tasks assigned to them — assign these so they show
            up for your team.
          </p>
        )}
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
            {canEdit
              ? "No tasks on this project yet."
              : "No tasks assigned to you on this project yet."}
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
                assigneeId={task.assigneeId}
                members={team}
                assigning={assigningTaskId === task.id}
                onAssign={(assigneeId) => void handleAssign(task.id, assigneeId)}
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

      <section className="mt-6">
        <h2 className={cn(CARD_LABEL_CLASS, "mb-2")}>Updates</h2>
        <UpdatesList
          jobId={job.id}
          organizationId={job.organizationId}
          canEdit={canEdit}
        />
      </section>

      {/* Homeowner replies are owner/office only, like the link itself. */}
      {canEdit && <ClientMessagesSection jobId={job.id} />}

      {/* Money is owner/office only; crew never see this section and RLS
          would return them nothing anyway. */}
      {canEdit && <ExpensesSection jobId={job.id} />}

      <section className="mt-6">
        <h2 className={cn(CARD_LABEL_CLASS, "mb-2")}>Activity</h2>
        <ActivityFeed jobId={job.id} organizationId={job.organizationId} />
      </section>
    </div>
  );
}

// Create, copy, share and reset the link the homeowner opens. The URL is
// built from the web app's own origin — the API lives elsewhere.
function ClientLinkCard({
  jobId,
  organizationId,
  jobName,
  clientName,
}: {
  jobId: string;
  organizationId: string;
  jobName: string;
  clientName: string | null;
}) {
  const linkQuery = useClientLink(jobId);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const link = linkQuery.data ?? null;
  const url =
    link === null ? null : `${window.location.origin}/c/${link.token}`;

  async function handleCreate() {
    setError(null);
    setBusy(true);
    try {
      await createClientLink({ organizationId, projectId: jobId });
    } catch (createError) {
      setError(friendlyRpcError(createError));
    }
    setBusy(false);
  }

  async function handleCopy() {
    if (url === null) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard access needs HTTPS or localhost; the link stays visible
      // on screen to copy by hand.
    }
  }

  async function handleShare() {
    if (url === null) return;
    try {
      await navigator.share({
        text: `Hi ${clientName ?? "there"}, you can follow the ${jobName} project here: ${url}`,
      });
    } catch {
      // The share sheet was dismissed — nothing to do.
    }
  }

  async function handleReset() {
    setError(null);
    setBusy(true);
    try {
      await resetClientLink({ organizationId, projectId: jobId });
      setConfirmingReset(false);
      setCopied(false);
    } catch (resetError) {
      setError(friendlyRpcError(resetError));
    }
    setBusy(false);
  }

  return (
    <div className="mb-4 rounded-2xl border bg-card p-4">
      <p className={CARD_LABEL_CLASS}>Client link</p>
      {linkQuery.isPending ? (
        <p className="mt-1.5 text-sm text-muted-foreground">Loading…</p>
      ) : linkQuery.isError ? (
        <p className="mt-1.5 text-sm text-muted-foreground">
          Couldn't load the client link — check your connection.
        </p>
      ) : link === null ? (
        <>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Create a private link and text it to your client. They see
            progress and published updates — no app, no account.
          </p>
          <Button
            onClick={() => void handleCreate()}
            disabled={busy}
            className="mt-3 min-h-11 gap-1.5 rounded-full px-4"
          >
            <Link2 className="size-4" aria-hidden="true" />
            Create link
          </Button>
        </>
      ) : (
        <>
          <p className="mt-2 rounded-xl bg-muted px-3 py-2 font-mono text-xs break-all text-muted-foreground">
            {url}
          </p>
          {confirmingReset ? (
            <div className="mt-3">
              <p className="text-sm font-medium text-foreground">
                Reset this link? The old one stops working the moment you do
                — you'll need to send your client the new one.
              </p>
              <div className="mt-2 flex gap-2">
                <Button
                  variant="destructive"
                  onClick={() => void handleReset()}
                  disabled={busy}
                  className="min-h-11 rounded-full px-4"
                >
                  {busy ? "Resetting…" : "Yes, reset it"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setConfirmingReset(false)}
                  disabled={busy}
                  className="min-h-11 rounded-full px-4"
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => void handleCopy()}
                className="min-h-11 gap-1.5 rounded-full px-4"
              >
                {copied ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <Copy className="size-4" aria-hidden="true" />
                )}
                {copied ? "Copied" : "Copy link"}
              </Button>
              {"share" in navigator && (
                <Button
                  variant="outline"
                  onClick={() => void handleShare()}
                  className="min-h-11 gap-1.5 rounded-full px-4"
                >
                  <Share2 className="size-4" aria-hidden="true" />
                  Share
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => setConfirmingReset(true)}
                className="min-h-11 gap-1.5 rounded-full px-4"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Reset link
              </Button>
            </div>
          )}
        </>
      )}
      {error !== null && (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

// What the homeowner wrote back, newest first. Message text renders as a
// plain text node — never HTML or Markdown.
function ClientMessagesSection({ jobId }: { jobId: string }) {
  const messagesQuery = useClientMessages(jobId);
  const messages = messagesQuery.data ?? [];
  const hasUnread = messages.some((message) => message.readAt === null);

  // Opening the job marks them read; the jobs-list dot clears on its next
  // fetch. Best effort — a failure just leaves the dot in place.
  useEffect(() => {
    if (!hasUnread) return;
    void markClientMessagesRead(jobId).catch(() => undefined);
  }, [hasUnread, jobId]);

  return (
    <section className="mt-6">
      <h2 className={cn(CARD_LABEL_CLASS, "mb-2")}>Messages from client</h2>
      {messagesQuery.isPending ? (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          Loading messages…
        </div>
      ) : messagesQuery.isError ? (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          Couldn't load messages — check your connection.
        </div>
      ) : messages.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          No messages yet — replies from the client link land here.
        </div>
      ) : (
        <ol className="space-y-3">
          {messages.map((message) => (
            <li key={message.id} className="rounded-2xl border bg-card p-4">
              <p className="text-sm whitespace-pre-wrap text-foreground">
                {message.body}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatDateTime(message.createdAt)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// The job's spend so far, totalled per currency so nothing gets mixed.
function ExpensesSection({ jobId }: { jobId: string }) {
  const expensesQuery = useExpenses(jobId);
  const expenses = expensesQuery.data ?? [];
  const totals = expenseTotals(expenses);

  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className={CARD_LABEL_CLASS}>Expenses</h2>
        {totals.length > 0 && (
          <span className="text-sm font-semibold tabular-nums text-foreground">
            {totals
              .map((total) => formatMoney(total.cents, total.currency))
              .join(" · ")}
          </span>
        )}
      </div>
      {expensesQuery.isPending && (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          Loading expenses…
        </div>
      )}
      {expensesQuery.isError && (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          Couldn't load expenses — check your connection.
        </div>
      )}
      {expensesQuery.data !== undefined &&
        (expenses.length === 0 ? (
          <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
            No expenses on this project yet — confirmed receipts land here.
          </div>
        ) : (
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
            {expenses.map((expense) => (
              <li
                key={expense.id}
                className="flex items-center gap-3 px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {expense.supplier ?? "Receipt"}
                  </p>
                  {expense.spentOn !== null && (
                    <p className="text-xs text-muted-foreground">
                      {formatDate(expense.spentOn)}
                    </p>
                  )}
                </div>
                <p className="shrink-0 text-sm font-bold tabular-nums text-foreground">
                  {formatMoney(expense.amountCents, expense.currency)}
                </p>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}

// The job's timeline, newest first. The hook keeps crew to team items; owner
// and office also see what went out to the client.
function ActivityFeed({
  jobId,
  organizationId,
}: {
  jobId: string;
  organizationId: string;
}) {
  const activityQuery = useActivity(jobId);
  const teamQuery = useTeam(organizationId);

  if (activityQuery.isPending) {
    return (
      <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        Loading activity…
      </div>
    );
  }

  if (activityQuery.isError) {
    return (
      <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        Couldn't load the activity feed — check your connection.
      </div>
    );
  }

  const items = activityQuery.data;
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        Nothing has happened on this project yet.
      </div>
    );
  }

  const names = new Map(
    (teamQuery.data ?? []).map((member) => [
      member.userId,
      member.fullName ?? member.email ?? "Teammate",
    ]),
  );

  return (
    <ol className="space-y-3">
      {items.map((item) => {
        const name =
          item.actorId === null
            ? "Teammate"
            : (names.get(item.actorId) ?? "Teammate");
        return (
          <li key={item.id} className="rounded-2xl border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">
                  {initialsOf(name)}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {item.summary}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(item.createdAt)}
                  </p>
                </div>
              </div>
              {item.visibility === "client" && (
                <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  Client
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// Who sent what, when. RLS picks the rows: crew see their own updates,
// owner and office see everyone's. The list polls while one is processing.
// Tapping a row opens the update's summary, transcript, photos and audio.
function UpdatesList({
  jobId,
  organizationId,
  canEdit,
}: {
  jobId: string;
  organizationId: string;
  canEdit: boolean;
}) {
  const capturesQuery = useCaptures(jobId);
  const teamQuery = useTeam(organizationId);

  if (capturesQuery.isPending) {
    return (
      <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        Loading updates…
      </div>
    );
  }

  if (capturesQuery.isError) {
    return (
      <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        Couldn't load updates — check your connection.
      </div>
    );
  }

  const captures = capturesQuery.data;
  if (captures.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        No updates yet — tap "New update" to send the first one.
      </div>
    );
  }

  const names = new Map(
    (teamQuery.data ?? []).map((member) => [
      member.userId,
      member.fullName ?? member.email ?? "Teammate",
    ]),
  );

  return (
    <ol className="space-y-3">
      {captures.map((capture) => (
        <li key={capture.id}>
          <Link
            to={`/projects/${jobId}/updates/${capture.id}`}
            className={cn(
              "block rounded-2xl border bg-card p-4 hover:bg-secondary/50",
              capture.audience === "internal" && "border-dashed bg-muted/50",
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-foreground">
                  {canEdit && capture.attention !== null && (
                    <TriangleAlert
                      className="size-4 shrink-0 text-red-600"
                      aria-label="Heads-up"
                    />
                  )}
                  {capture.authorId === null
                    ? "Teammate"
                    : (names.get(capture.authorId) ?? "Teammate")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(capture.submittedAt ?? capture.createdAt)}
                  {" · "}
                  {capture.audience === "client" ? "Client update" : "Internal"}
                </p>
              </div>
              <CaptureStatusChip capture={capture} />
            </div>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function CaptureStatusChip({ capture }: { capture: CaptureListItem }) {
  const base =
    "inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium";
  if (capture.status === "ready") {
    return (
      <span
        className={cn(
          base,
          "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400",
        )}
      >
        Ready
      </span>
    );
  }
  if (capture.status === "failed") {
    return (
      <span className={cn(base, "bg-destructive/10 text-destructive")}>
        Failed
      </span>
    );
  }
  // pending and processing both read as "Processing…" — the crew doesn't
  // care which internal step it's on.
  return (
    <span className={cn(base, "bg-secondary text-secondary-foreground")}>
      Processing…
    </span>
  );
}

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

function memberName(member: TeamMember): string {
  return member.fullName ?? member.email ?? "Teammate";
}

function TaskRow({
  title,
  done,
  canEdit,
  saving,
  onToggle,
  assigneeId,
  members,
  assigning,
  onAssign,
}: {
  title: string;
  done: boolean;
  canEdit: boolean;
  saving: boolean;
  onToggle: (nowDone: boolean) => void;
  assigneeId: string | null;
  members: TeamMember[];
  assigning: boolean;
  onAssign: (assigneeId: string | null) => void;
}) {
  const assignee = members.find((member) => member.userId === assigneeId);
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
      {canEdit && (
        <span className="flex shrink-0 items-center gap-1.5">
          {assignee !== undefined && (
            <span
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-bold text-secondary-foreground"
              aria-hidden="true"
            >
              {initialsOf(memberName(assignee))}
            </span>
          )}
          <select
            value={assigneeId ?? ""}
            disabled={assigning}
            onChange={(event) =>
              onAssign(event.target.value === "" ? null : event.target.value)
            }
            aria-label={`Assignee for "${title}"`}
            className="h-9 max-w-32 truncate rounded-full border bg-card px-2.5 text-xs font-medium text-foreground disabled:opacity-50"
          >
            <option value="">Unassigned</option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {memberName(member)}
              </option>
            ))}
          </select>
        </span>
      )}
    </li>
  );
}
