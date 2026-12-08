import { clientMessageSchema, type ClientView } from "@sharedlook/shared";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Check, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiGetPublic, apiPostPublic } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { queryClient } from "@/lib/query-client";

const CARD_LABEL_CLASS =
  "text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

// The homeowner's page, opened from a texted link: no login, no app
// navigation, nothing but what the API's allow-list sends. Message bodies
// render as plain text nodes — never HTML or Markdown — with
// whitespace-pre-wrap keeping the line breaks.
export default function ClientTracking() {
  const { token } = useParams();

  const viewQuery = useQuery({
    queryKey: ["client-view", token],
    enabled: token !== undefined,
    // A dead link stays dead; retrying would only delay the message.
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 2,
    queryFn: () => apiGetPublic<ClientView>(`/public/c/${token ?? ""}`),
  });

  const notFound =
    viewQuery.error instanceof ApiError && viewQuery.error.status === 404;

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* React 19 hoists these into <head>. A private link should never be
          indexed, and never leak itself through a Referer header. */}
      <meta name="robots" content="noindex" />
      <meta name="referrer" content="no-referrer" />

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pb-10">
        {viewQuery.isPending ? (
          <div className="mt-10 rounded-3xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
            Loading your project…
          </div>
        ) : viewQuery.isError ? (
          notFound ? (
            <NotFound />
          ) : (
            <div className="mt-10 flex flex-col items-center gap-3 rounded-3xl border border-dashed bg-card p-8 text-center">
              <p className="text-sm text-muted-foreground">
                Couldn't load the page — check your connection and try again.
              </p>
              <Button
                variant="outline"
                className="min-h-11 rounded-full px-5"
                onClick={() => void viewQuery.refetch()}
              >
                Try again
              </Button>
            </div>
          )
        ) : (
          <ProjectView view={viewQuery.data} token={token ?? ""} />
        )}

        <footer className="mt-auto pt-10 text-center text-xs text-muted-foreground/70">
          <p className="flex items-center justify-center gap-1">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Secure link, no account needed.
          </p>
        </footer>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="mt-10 rounded-3xl border bg-card p-8 text-center">
      <p className="text-base font-semibold text-foreground">
        We couldn't find that link
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        It may have been reset. Ask your contractor to send a fresh one.
      </p>
    </div>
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

function ProjectView({ view, token }: { view: ClientView; token: string }) {
  const [enlarged, setEnlarged] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <header className="flex items-center gap-3 py-5">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-lg font-bold text-primary-foreground">
          {initialsOf(view.companyName)}
        </div>
        <p className="text-base font-bold text-foreground">
          {view.companyName}
        </p>
      </header>

      <h1 className="text-2xl font-bold text-foreground">{view.jobName}</h1>

      <div className="rounded-3xl border bg-card p-4">
        <p className={`mb-3 ${CARD_LABEL_CLASS}`}>Where your project stands</p>
        {view.progress.total === 0 ? (
          <p className="text-sm text-muted-foreground">
            The work plan is being put together.
          </p>
        ) : (
          <>
            <Progress
              value={(view.progress.done / view.progress.total) * 100}
              className="mb-2 h-1.5"
            />
            <p className="text-sm font-medium text-foreground">
              {view.progress.done} of {view.progress.total} steps done
            </p>
          </>
        )}
      </div>

      {view.targetDate !== null && (
        <div className="flex items-center gap-3 rounded-3xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-900 dark:bg-sky-950/40">
          <CalendarCheck
            className="size-8 shrink-0 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-sky-900 dark:text-sky-200">
            Target finish: {formatDate(view.targetDate)}
          </p>
        </div>
      )}

      <section>
        <h2 className={`mb-2 ${CARD_LABEL_CLASS}`}>Updates from your crew</h2>
        {view.updates.length === 0 ? (
          <p className="rounded-3xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">
            No updates yet — we'll post here after each visit.
          </p>
        ) : (
          <ol className="space-y-3">
            {view.updates.map((update, index) => (
              <li key={index} className="rounded-3xl border bg-card p-4">
                <p className="text-xs text-muted-foreground/80">
                  {formatDateTime(update.publishedAt)}
                </p>
                <p className="mt-1.5 text-[15px] leading-relaxed whitespace-pre-wrap text-foreground/90">
                  {update.body}
                </p>
                {update.photos.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {update.photos.map((photo) => (
                      <button
                        key={photo}
                        type="button"
                        className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted"
                        onClick={() => setEnlarged(photo)}
                        aria-label="Enlarge photo"
                      >
                        <img
                          src={photo}
                          alt="Project photo"
                          className="size-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <ReplySection token={token} messages={view.messages} />

      {enlarged !== null && (
        <button
          type="button"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setEnlarged(null)}
          aria-label="Close photo"
        >
          <img
            src={enlarged}
            alt="Project photo, enlarged"
            className="max-h-full max-w-full rounded-2xl object-contain"
          />
        </button>
      )}
    </div>
  );
}

function ReplySection({
  token,
  messages,
}: {
  token: string;
  messages: ClientView["messages"];
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sentBody, setSentBody] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = clientMessageSchema.safeParse({ body: draft });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Type a message first.");
      return;
    }
    setError(null);
    setSending(true);
    try {
      const sent = await apiPostPublic<{ body: string; createdAt: string }>(
        `/public/c/${token}/messages`,
        parsed.data,
      );
      setSentBody(sent.body);
      setDraft("");
      await queryClient.invalidateQueries({
        queryKey: ["client-view", token],
      });
    } catch (sendError) {
      setError(
        sendError instanceof ApiError
          ? sendError.message
          : "Something went wrong — please try again.",
      );
    }
    setSending(false);
  }

  return (
    <section>
      <h2 className={`mb-2 ${CARD_LABEL_CLASS}`}>Your messages</h2>
      {messages.length > 0 && (
        <ol className="mb-3 space-y-2">
          {messages.map((message, index) => (
            <li key={index} className="rounded-2xl border bg-card p-3.5">
              <p className="text-sm whitespace-pre-wrap text-foreground/90">
                {message.body}
              </p>
              <p className="mt-1 text-xs text-muted-foreground/80">
                {formatDateTime(message.createdAt)}
              </p>
            </li>
          ))}
        </ol>
      )}

      {sentBody !== null && (
        <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          <Check className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 whitespace-pre-wrap">
            Sent: {sentBody}
          </span>
        </p>
      )}

      <form onSubmit={(event) => void handleSend(event)} noValidate>
        <Textarea
          rows={2}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Questions? Write to your crew here…"
          className="bg-card text-base"
          aria-label="Your message"
        />
        {error !== null && (
          <p role="alert" className="mt-1.5 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={sending || draft.trim() === ""}
          className="mt-2 min-h-12 w-full rounded-full font-semibold"
        >
          {sending ? "Sending…" : "Send message"}
        </Button>
      </form>
    </section>
  );
}
