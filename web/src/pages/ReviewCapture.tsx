import { CONTAINS_MONEY, type Json } from "@sharedlook/shared";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Mic,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useJob } from "@/hooks/use-jobs";
import {
  acceptAllTier2,
  decideChange,
  publishClientUpdate,
  useReviewCapture,
  type ReviewCaptureDetail,
  type ReviewChange,
} from "@/hooks/use-review";
import { useSignedUrls } from "@/hooks/use-signed-urls";
import { useTeam } from "@/hooks/use-team";
import { friendlyRpcError } from "@/lib/auth-errors";
import { currencySymbol, formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const CARD_LABEL_CLASS =
  "text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

const TASK_STATUS_LABELS: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};

// The before/after payloads are jsonb; these read one field without trusting
// its shape.
function jsonString(value: Json | null, key: string): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const field = (value as Record<string, Json | undefined>)[key];
  return typeof field === "string" ? field : null;
}

function jsonNumber(value: Json | null, key: string): number | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const field = (value as Record<string, Json | undefined>)[key];
  return typeof field === "number" ? field : null;
}

function jsonStringArray(value: Json | null, key: string): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return [];
  }
  const field = (value as Record<string, Json | undefined>)[key];
  if (!Array.isArray(field)) return [];
  return field.filter((item): item is string => typeof item === "string");
}

function BackLink() {
  return (
    <Link
      to="/review"
      className="-ml-1 flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground"
    >
      <ArrowLeft className="size-5" />
      Review
    </Link>
  );
}

export default function ReviewCapture() {
  const { captureId } = useParams();
  const captureQuery = useReviewCapture(captureId);

  if (captureQuery.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Loading…
        </div>
      </div>
    );
  }

  if (captureQuery.isError) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink />
        <div className="mt-3 flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn't load this update — check your connection and try again.
          </p>
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5"
            onClick={() => void captureQuery.refetch()}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const detail = captureQuery.data;
  if (detail === null) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Update not found.
        </div>
      </div>
    );
  }

  return <CaptureReview detail={detail} />;
}

function CaptureReview({ detail }: { detail: ReviewCaptureDetail }) {
  const { membership } = useAuth();
  const teamQuery = useTeam(membership?.organizationId);
  // For task titles: the changes only carry task ids.
  const jobQuery = useJob(detail.projectId);
  const urlsQuery = useSignedUrls(detail.media.map((item) => item.storagePath));

  const urls = urlsQuery.data ?? new Map<string, string>();
  const photos = detail.media.filter((item) => item.kind === "photo");
  const receipt = detail.media.find((item) => item.kind === "receipt");
  const audio = detail.media.find((item) => item.kind === "audio");

  const taskTitles = new Map(
    (jobQuery.data?.tasks ?? []).map((task) => [task.id, task.title]),
  );
  const authorName =
    detail.authorId === null
      ? "Teammate"
      : ((teamQuery.data ?? []).find((m) => m.userId === detail.authorId)
          ?.fullName ?? "Teammate");

  const tier2 = detail.changes.filter((change) => change.tier === 2);
  const expenses = detail.changes.filter((change) => change.type === "expense");
  const clientUpdates = detail.changes.filter(
    (change) => change.type === "client_update",
  );

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5">
        <BackLink />
        <h1 className="text-2xl font-bold text-foreground">
          {detail.projectName}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {authorName}
          {" · "}
          {formatDateTime(detail.sentAt)}
          {" · "}
          {detail.audience === "client" ? "Client update" : "Internal"}
        </p>
      </header>

      <FiledAutomatically
        detail={detail}
        photos={photos.map((item) => urls.get(item.storagePath))}
        audioUrl={audio === undefined ? undefined : urls.get(audio.storagePath)}
      />

      <NeedsYourOk
        captureId={detail.id}
        changes={tier2}
        taskTitles={taskTitles}
      />

      {expenses.length > 0 && (
        <section className="mt-6">
          <h2 className={cn(CARD_LABEL_CLASS, "mb-2")}>
            Expenses — confirmed one at a time
          </h2>
          <div className="space-y-3">
            {expenses.map((change) => (
              <ExpenseCard
                key={change.id}
                change={change}
                receiptUrl={
                  receipt === undefined
                    ? undefined
                    : urls.get(receipt.storagePath)
                }
              />
            ))}
          </div>
        </section>
      )}

      {clientUpdates.length > 0 && (
        <section className="mt-6">
          <h2 className={cn(CARD_LABEL_CLASS, "mb-2")}>Goes to your client</h2>
          <div className="space-y-3">
            {clientUpdates.map((change) => (
              <ClientUpdateCard
                key={change.id}
                change={change}
                photos={photos}
                urls={urls}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filed automatically: tier 1, already applied by the pipeline.

function GreenCheck() {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
      <Check className="size-3" aria-hidden="true" />
    </span>
  );
}

function FiledAutomatically({
  detail,
  photos,
  audioUrl,
}: {
  detail: ReviewCaptureDetail;
  photos: (string | undefined)[];
  audioUrl: string | undefined;
}) {
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const transcript = detail.transcript ?? detail.noteText;
  const fromVoice = detail.transcript !== null;

  return (
    <section>
      <h2 className={cn(CARD_LABEL_CLASS, "mb-2")}>Filed automatically</h2>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {detail.summary !== null && (
          <li className="flex items-start gap-2.5 px-3.5 py-2.5">
            <GreenCheck />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Summary</p>
              <p className="text-sm text-muted-foreground">{detail.summary}</p>
            </div>
          </li>
        )}
        {photos.length > 0 && (
          <li className="px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <GreenCheck />
              <p className="text-sm font-medium text-foreground">
                {photos.length === 1
                  ? "1 photo attached"
                  : `${String(photos.length)} photos attached`}
              </p>
            </div>
            <div className="mt-2 flex gap-2 overflow-x-auto pl-7.5">
              {photos.map((url, index) =>
                url === undefined ? (
                  <div
                    key={index}
                    className="h-20 w-28 shrink-0 rounded-lg border bg-muted"
                  />
                ) : (
                  <img
                    key={index}
                    src={url}
                    alt={`Photo ${String(index + 1)}`}
                    className="h-20 w-28 shrink-0 rounded-lg border object-cover"
                  />
                ),
              )}
            </div>
          </li>
        )}
        {audioUrl !== undefined && (
          <li className="flex items-center gap-2.5 px-3.5 py-2.5">
            <GreenCheck />
            <p className="shrink-0 text-sm font-medium text-foreground">
              Voice note
            </p>
            <audio controls src={audioUrl} className="h-9 w-full min-w-0" />
          </li>
        )}
      </ul>

      {transcript !== null && (
        <div className="mt-3 overflow-hidden rounded-2xl border bg-card">
          <button
            type="button"
            onClick={() => setTranscriptOpen((open) => !open)}
            className="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-sm font-medium text-foreground"
          >
            <Mic
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            {fromVoice ? "Voice note transcript" : "Typed note"}
            <ChevronDown
              className={cn(
                "ml-auto size-4 text-muted-foreground transition-transform",
                transcriptOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>
          {transcriptOpen && (
            <p className="border-t bg-secondary/60 px-3.5 py-3 text-sm italic text-muted-foreground">
              “{transcript}”
            </p>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Needs your OK: tier 2, each with Accept / Reject and one "Accept all".

function DecisionChip({ status }: { status: string }) {
  const base =
    "inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium";
  if (status === "accepted") {
    return (
      <span className={cn(base, "bg-emerald-100 text-emerald-800")}>
        Accepted
      </span>
    );
  }
  return (
    <span className={cn(base, "bg-secondary text-muted-foreground")}>
      Rejected
    </span>
  );
}

function BeforeAfter({ from, to }: { from: string | null; to: string }) {
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
      {from !== null && (
        <>
          <span className="text-muted-foreground line-through decoration-muted-foreground/40">
            {from}
          </span>
          <ArrowRight
            className="size-3.5 text-muted-foreground"
            aria-hidden="true"
          />
        </>
      )}
      <span className="rounded-md bg-accent px-1.5 py-0.5 font-semibold text-accent-foreground">
        {to}
      </span>
    </p>
  );
}

function Reason({ reason }: { reason: string | null }) {
  if (reason === null) return null;
  return (
    <p className="mt-1 text-sm italic text-muted-foreground">{reason}</p>
  );
}

// What one tier-2 change proposes, in words and a before -> after line.
function tier2Rendering(
  change: ReviewChange,
  taskTitles: Map<string, string>,
): { label: string; from: string | null; to: string } {
  const taskTitle =
    change.targetId === null
      ? "a task"
      : (taskTitles.get(change.targetId) ?? "a deleted task");

  if (change.type === "task_status") {
    const from = jsonString(change.before, "status");
    const to = jsonString(change.after, "status") ?? "?";
    return {
      label: `Task · ${taskTitle}`,
      from: from === null ? null : (TASK_STATUS_LABELS[from] ?? from),
      to: TASK_STATUS_LABELS[to] ?? to,
    };
  }
  if (change.type === "due_date_change") {
    const from = jsonString(change.before, "due_date");
    const to = jsonString(change.after, "due_date");
    return {
      label: `Due date · ${taskTitle}`,
      from: from === null ? "No date" : formatDate(from),
      to: to === null ? "No date" : formatDate(to),
    };
  }
  if (change.type === "target_date_change") {
    const from = jsonString(change.before, "target_date");
    const to = jsonString(change.after, "target_date");
    return {
      label: "Job target date",
      from: from === null ? "No date" : formatDate(from),
      to: to === null ? "No date" : formatDate(to),
    };
  }
  // new_task
  const title = jsonString(change.after, "title") ?? "New task";
  const due = jsonString(change.after, "due_date");
  return {
    label: "New task",
    from: null,
    to: due === null ? title : `${title} · due ${formatDate(due)}`,
  };
}

function NeedsYourOk({
  captureId,
  changes,
  taskTitles,
}: {
  captureId: string;
  changes: ReviewChange[];
  taskTitles: Map<string, string>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [acceptingAll, setAcceptingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (changes.length === 0) return null;
  const pending = changes.filter((change) => change.status === "pending");
  const busy = busyId !== null || acceptingAll;

  async function handleDecide(changeId: string, accept: boolean) {
    setError(null);
    setBusyId(changeId);
    try {
      await decideChange(changeId, accept);
    } catch (err) {
      setError(friendlyRpcError(err));
    }
    setBusyId(null);
  }

  async function handleAcceptAll() {
    setError(null);
    setAcceptingAll(true);
    try {
      await acceptAllTier2(captureId);
    } catch (err) {
      setError(friendlyRpcError(err));
    }
    setAcceptingAll(false);
  }

  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className={CARD_LABEL_CLASS}>Needs your OK</h2>
        {pending.length > 0 && (
          <button
            type="button"
            onClick={() => void handleAcceptAll()}
            disabled={busy}
            className="text-xs font-semibold text-foreground underline underline-offset-2 disabled:opacity-50"
          >
            {acceptingAll ? "Accepting…" : "Accept all"}
          </button>
        )}
      </div>
      {error !== null && (
        <p role="alert" className="mb-2 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {changes.map((change) => {
          const { label, from, to } = tier2Rendering(change, taskTitles);
          const decided = change.status !== "pending";
          return (
            <li
              key={change.id}
              className={cn("px-3.5 py-3", decided && "opacity-60")}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className={CARD_LABEL_CLASS}>{label}</p>
                  <BeforeAfter from={from} to={to} />
                  <Reason reason={change.reason} />
                </div>
                {decided && <DecisionChip status={change.status} />}
              </div>
              {!decided && (
                <div className="mt-2.5 flex justify-end gap-2">
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void handleDecide(change.id, false)}
                    className="min-h-10 rounded-full px-4 text-red-600 hover:text-red-600"
                  >
                    Reject
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => void handleDecide(change.id, true)}
                    className="min-h-10 rounded-full px-4"
                  >
                    {busyId === change.id ? "Saving…" : "Accept"}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Expenses: tier 4, editable, one at a time, with the receipt beside them.

function ExpenseCard({
  change,
  receiptUrl,
}: {
  change: ReviewChange;
  receiptUrl: string | undefined;
}) {
  const initialCents = jsonNumber(change.after, "amount_cents");
  const currency = jsonString(change.after, "currency") ?? "USD";
  const [supplier, setSupplier] = useState(
    jsonString(change.after, "supplier") ?? "",
  );
  const [amount, setAmount] = useState(
    initialCents === null ? "" : (initialCents / 100).toFixed(2),
  );
  const [spentOn, setSpentOn] = useState(
    jsonString(change.after, "spent_on") ?? "",
  );
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decided = change.status !== "pending";

  async function handleAccept() {
    const parsed = Number(amount);
    if (amount.trim() === "" || Number.isNaN(parsed) || parsed < 0) {
      setError("Enter the amount first.");
      return;
    }
    setError(null);
    setBusy("accept");
    try {
      await decideChange(change.id, true, {
        supplier: supplier.trim() === "" ? null : supplier.trim(),
        amount_cents: Math.round(parsed * 100),
        currency,
        spent_on: spentOn === "" ? null : spentOn,
      });
    } catch (err) {
      setError(friendlyRpcError(err));
    }
    setBusy(null);
  }

  async function handleReject() {
    setError(null);
    setBusy("reject");
    try {
      await decideChange(change.id, false);
    } catch (err) {
      setError(friendlyRpcError(err));
    }
    setBusy(null);
  }

  return (
    <div
      className={cn("rounded-2xl border bg-card p-3.5", decided && "opacity-60")}
    >
      <div className="flex gap-3.5">
        {/* The receipt the numbers came from, for checking side by side. */}
        {receiptUrl !== undefined ? (
          <img
            src={receiptUrl}
            alt="Receipt"
            className="h-32 w-24 shrink-0 rounded-lg border object-cover"
          />
        ) : (
          <div className="flex h-32 w-24 shrink-0 items-center justify-center rounded-lg border bg-muted text-center text-xs text-muted-foreground">
            No receipt photo
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <Label
              htmlFor={`supplier-${change.id}`}
              className="text-xs text-muted-foreground"
            >
              Supplier
            </Label>
            <Input
              id={`supplier-${change.id}`}
              value={supplier}
              disabled={decided}
              onChange={(event) => setSupplier(event.target.value)}
              className="mt-1 h-10"
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <Label
                htmlFor={`amount-${change.id}`}
                className="text-xs text-muted-foreground"
              >
                Amount ({currencySymbol(currency)})
              </Label>
              <Input
                id={`amount-${change.id}`}
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                disabled={decided}
                onChange={(event) => setAmount(event.target.value)}
                className="mt-1 h-10 tabular-nums"
              />
            </div>
            <div className="flex-1">
              <Label
                htmlFor={`date-${change.id}`}
                className="text-xs text-muted-foreground"
              >
                Date
              </Label>
              <Input
                id={`date-${change.id}`}
                type="date"
                value={spentOn}
                disabled={decided}
                onChange={(event) => setSpentOn(event.target.value)}
                className="mt-1 h-10"
              />
            </div>
          </div>
          <Reason reason={change.reason} />
        </div>
      </div>
      {error !== null && (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center justify-end gap-2">
        {decided ? (
          <DecisionChip status={change.status} />
        ) : (
          <>
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => void handleReject()}
              className="min-h-10 rounded-full px-4 text-red-600 hover:text-red-600"
            >
              {busy === "reject" ? "Saving…" : "Reject"}
            </Button>
            <Button
              disabled={busy !== null}
              onClick={() => void handleAccept()}
              className="min-h-10 rounded-full px-4"
            >
              {busy === "accept" ? "Saving…" : "Accept"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Goes to your client: the editable draft, photo picks, and the money check.

function ClientUpdateCard({
  change,
  photos,
  urls,
}: {
  change: ReviewChange;
  photos: { storagePath: string }[];
  urls: Map<string, string>;
}) {
  const [body, setBody] = useState(jsonString(change.after, "text") ?? "");
  const [selected, setSelected] = useState<Set<string>>(
    () =>
      new Set(
        jsonStringArray(change.after, "photo_paths").filter((path) =>
          photos.some((photo) => photo.storagePath === path),
        ),
      ),
  );
  const [moneyChecked, setMoneyChecked] = useState(false);
  const [busy, setBusy] = useState<"publish" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decided = change.status !== "pending";
  const mentionsMoney = CONTAINS_MONEY.test(body);

  function togglePhoto(path: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  async function handlePublish() {
    setError(null);
    setBusy("publish");
    try {
      await publishClientUpdate({
        changeId: change.id,
        body,
        photoPaths: photos
          .map((photo) => photo.storagePath)
          .filter((path) => selected.has(path)),
        confirmMoney: moneyChecked,
      });
    } catch (err) {
      setError(friendlyRpcError(err));
    }
    setBusy(null);
  }

  async function handleDontSend() {
    setError(null);
    setBusy("reject");
    try {
      await decideChange(change.id, false);
    } catch (err) {
      setError(friendlyRpcError(err));
    }
    setBusy(null);
  }

  if (decided) {
    return (
      <div className="rounded-2xl border bg-card p-3.5 opacity-60">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm leading-relaxed text-foreground">
            {jsonString(change.after, "text")}
          </p>
          {change.status === "accepted" ? (
            <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              Sent to your client
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              Not sent
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border bg-card p-3.5">
      <Textarea
        aria-label="Client update text"
        rows={5}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        className="min-h-28 text-sm leading-relaxed"
      />

      {/* The receipt is never offered here — only the capture's photos. */}
      {photos.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted-foreground">
            Photos to include
          </p>
          <div className="mt-1.5 flex gap-2 overflow-x-auto">
            {photos.map((photo) => {
              const url = urls.get(photo.storagePath);
              const isOn = selected.has(photo.storagePath);
              return (
                <button
                  key={photo.storagePath}
                  type="button"
                  aria-pressed={isOn}
                  onClick={() => togglePhoto(photo.storagePath)}
                  className={cn(
                    "relative h-20 w-28 shrink-0 overflow-hidden rounded-lg border",
                    isOn ? "ring-2 ring-primary" : "opacity-50",
                  )}
                >
                  {url === undefined ? (
                    <span className="block size-full bg-muted" />
                  ) : (
                    <img
                      src={url}
                      alt="Photo"
                      className="size-full object-cover"
                    />
                  )}
                  {isOn && (
                    <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-3" aria-hidden="true" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mentionsMoney && (
        <div className="mt-3 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-amber-900">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
            This update mentions money.
          </p>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <Checkbox
              checked={moneyChecked}
              onCheckedChange={(checked) => setMoneyChecked(checked === true)}
              className="size-5"
            />
            I've checked this
          </label>
        </div>
      )}

      {error !== null && (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        <Button
          variant="outline"
          disabled={busy !== null}
          onClick={() => void handleDontSend()}
          className="min-h-11 rounded-full px-4 text-red-600 hover:text-red-600"
        >
          {busy === "reject" ? "Saving…" : "Don't send"}
        </Button>
        <Button
          disabled={
            busy !== null ||
            body.trim() === "" ||
            (mentionsMoney && !moneyChecked)
          }
          onClick={() => void handlePublish()}
          className="min-h-11 rounded-full px-5"
        >
          {busy === "publish" ? "Publishing…" : "Publish"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Never part of "Accept all" — sending to your client is always its own
        step.
      </p>
    </div>
  );
}
