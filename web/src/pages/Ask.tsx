import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Mic, Send, Sparkles, Square } from "lucide-react";
import type { AskAnswer, AskPhoto, AskSource } from "@sharedlook/shared";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useJobs } from "@/hooks/use-jobs";
import {
  isRecordingSupported,
  useVoiceRecorder,
} from "@/hooks/use-voice-recorder";
import { ApiError, apiPost, apiPostAudio } from "@/lib/api";
import { askSourceHref, askSourceLabel } from "@/lib/ask-links";
import { GENERIC_MESSAGE } from "@/lib/auth-errors";
import { config } from "@/lib/config";
import { cn } from "@/lib/utils";

// One bubble of the conversation. Lives in memory only: navigating away or
// reloading starts a fresh conversation, by design.
interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  sources?: AskSource[];
  photos?: AskPhoto[];
  needsProject?: boolean;
}

function exampleQuestions(projectName: string | undefined): string[] {
  if (projectName === undefined) {
    return [
      "What paint did we use on the exterior?",
      "What's the status of our latest project?",
      "Show me photos from last week",
      "What did the client last say?",
    ];
  }
  return [
    `What paint did we use on the exterior at ${projectName}?`,
    `What's the status of ${projectName}?`,
    `Show me photos from ${projectName} last week`,
    `What did the client last say on ${projectName}?`,
  ];
}

// A 404 from these routes means one thing: the api is running without
// ASK_ENABLED=true (it reads .env only at startup). Say so, instead of the
// generic message, so a demo setup problem explains itself.
function askErrorMessage(caught: unknown): string {
  if (caught instanceof ApiError) {
    if (caught.status === 404) {
      return "Ask isn't switched on in the API — set ASK_ENABLED=true in api/.env and restart the api.";
    }
    return caught.message;
  }
  return GENERIC_MESSAGE;
}

function formatSeconds(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes)}:${String(seconds).padStart(2, "0")}`;
}

function SourceChips({ sources }: { sources: AskSource[] }) {
  if (sources.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {sources.map((source) => (
        <Link
          key={`${source.kind}-${source.id}`}
          to={askSourceHref(source)}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground hover:bg-accent"
        >
          {askSourceLabel(source)}
          {source.date !== null && (
            <span className="text-muted-foreground">{source.date}</span>
          )}
        </Link>
      ))}
    </div>
  );
}

function PhotoThumbs({ photos }: { photos: AskPhoto[] }) {
  if (photos.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {photos.map((photo) => (
        <Link key={photo.url} to={`/projects/${photo.project_id}`}>
          {/* Signed URLs last ten minutes, so old bubbles' photos go stale —
              fine for a conversation that lives in memory anyway. */}
          <img
            src={photo.url}
            alt="Job photo"
            loading="lazy"
            className="h-20 w-28 shrink-0 rounded-lg border object-cover"
          />
        </Link>
      ))}
    </div>
  );
}

export default function Ask() {
  const { membership } = useAuth();
  const jobsQuery = useJobs(membership?.organizationId);
  const recorder = useVoiceRecorder();

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const transcribedBlobRef = useRef<Blob | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const voiceEnabled = config.voiceEnabled && isRecordingSupported();
  const recState = recorder.state;
  const recording = recState.status === "recording";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns.length, pending]);

  // A finished recording goes to the API and its words land in the text box
  // for a quick fix before sending — the capture screen's preview pattern.
  // Nothing is sent to Claude until the person taps Send.
  useEffect(() => {
    if (recState.status !== "recorded") return;
    if (transcribedBlobRef.current === recState.blob) return;
    transcribedBlobRef.current = recState.blob;
    const mime = (recState.mimeType.split(";")[0] ?? "").trim() || "audio/webm";
    void (async () => {
      setTranscribing(true);
      setError(null);
      try {
        const { text } = await apiPostAudio<{ text: string }>(
          "/ask/transcribe",
          recState.blob,
          mime,
        );
        setInput(text);
      } catch (caught) {
        setError(askErrorMessage(caught));
      } finally {
        setTranscribing(false);
        recorder.discard();
      }
    })();
  }, [recState, recorder]);

  async function send(question: string): Promise<void> {
    const trimmed = question.trim();
    if (trimmed === "" || pending || transcribing) return;
    // The last six turns ride along so follow-ups ("and the week before?")
    // make sense. History never leaves this component otherwise.
    const history = turns
      .slice(-6)
      .map((turn) => ({ role: turn.role, text: turn.text.slice(0, 2000) }));
    setTurns((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");
    setError(null);
    setPending(true);
    try {
      const answer = await apiPost<AskAnswer>("/ask", {
        question: trimmed,
        history,
      });
      setTurns((prev) => [
        ...prev,
        {
          role: "assistant",
          text: answer.answer,
          sources: answer.sources,
          photos: answer.photos,
          needsProject: answer.needs_project,
        },
      ]);
    } catch (caught) {
      setError(askErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  const examples = exampleQuestions(jobsQuery.data?.[0]?.name);

  return (
    <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col">
      <h1 className="text-lg font-bold text-foreground">Ask</h1>
      <p className="text-sm text-muted-foreground">
        Answers come from your own projects, updates and messages.
      </p>

      <div className="mt-4 flex-1 space-y-3">
        {turns.length === 0 && !pending && (
          <div className="rounded-2xl border border-dashed bg-card p-6">
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Sparkles className="size-4" aria-hidden="true" />
              Try asking
            </p>
            <ul className="mt-3 space-y-2">
              {examples.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    onClick={() => {
                      setInput(example);
                    }}
                    className="w-full rounded-xl border bg-background px-3 py-2 text-left text-sm text-foreground hover:bg-secondary"
                  >
                    {example}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {turns.map((turn, index) => (
          <div
            key={index}
            className={cn(
              "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm",
              turn.role === "user"
                ? "ml-auto bg-primary text-primary-foreground"
                : "border bg-card text-foreground",
            )}
          >
            <p className="whitespace-pre-wrap">{turn.text}</p>
            {turn.role === "assistant" && (
              <>
                <SourceChips sources={turn.sources ?? []} />
                <PhotoThumbs photos={turn.photos ?? []} />
                {turn.needsProject === true && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Tip: name the project in your question.
                  </p>
                )}
              </>
            )}
          </div>
        ))}

        {pending && (
          <div className="max-w-[85%] rounded-2xl border bg-card px-3.5 py-2.5 text-sm text-muted-foreground">
            Thinking…
          </div>
        )}

        {error !== null && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="sticky bottom-0 mt-4 border-t bg-background pt-3 pb-1">
        {recording && (
          <p className="mb-2 text-center text-sm font-medium text-foreground">
            Recording… {formatSeconds(recState.seconds)} — tap the square to
            stop
          </p>
        )}
        {transcribing && (
          <p className="mb-2 text-center text-sm text-muted-foreground">
            Transcribing…
          </p>
        )}
        {recState.status === "denied" && (
          <p role="alert" className="mb-2 text-center text-sm text-destructive">
            Microphone access is blocked — type your question instead.
          </p>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(input);
              }
            }}
            placeholder="Ask about your projects…"
            rows={2}
            maxLength={1000}
            className="min-h-11 flex-1 resize-none"
          />
          {voiceEnabled && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={pending || transcribing}
              aria-label={recording ? "Stop recording" : "Ask by voice"}
              onClick={() => {
                if (recording) recorder.stop();
                else void recorder.start();
              }}
              className={cn(
                "size-11 shrink-0 rounded-full",
                recording && "animate-pulse border-red-500 text-red-600",
              )}
            >
              {recording ? (
                <Square className="size-4 fill-current" aria-hidden="true" />
              ) : (
                <Mic className="size-5" aria-hidden="true" />
              )}
            </Button>
          )}
          <Button
            type="button"
            size="icon"
            disabled={pending || transcribing || input.trim() === ""}
            aria-label="Send"
            onClick={() => void send(input)}
            className="size-11 shrink-0 rounded-full"
          >
            <Send className="size-5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
