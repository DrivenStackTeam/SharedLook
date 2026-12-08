import {
  ArrowLeft,
  Camera,
  Check,
  ImagePlus,
  Mic,
  ReceiptText,
  RotateCcw,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import {
  deleteCaptureAudio,
  ensureDraftCapture,
  submitCapture,
  transcribeCapture,
  uploadCaptureItem,
  type CaptureUpload,
} from "@/hooks/use-captures";
import { useJob } from "@/hooks/use-jobs";
import {
  isRecordingSupported,
  useVoiceRecorder,
} from "@/hooks/use-voice-recorder";
import { ApiError } from "@/lib/api";
import { friendlyRpcError } from "@/lib/auth-errors";
import { config } from "@/lib/config";
import { resizeImageToJpeg } from "@/lib/image-resize";
import { cn } from "@/lib/utils";

const SECTION_LABEL_CLASS =
  "text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase";

const MAX_PHOTOS = 5;

const TRANSCRIBE_UNAVAILABLE =
  "We couldn't transcribe the voice note — you can type it instead.";

interface PickedImage {
  localId: string;
  blob: Blob;
  previewUrl: string;
}

// The preview around a recording: uploading + transcribing ("working"), the
// editable box ("ready"), or a plain message ("failed") — sending still
// works then, and processing transcribes on the server instead.
type TranscriptionState =
  | { status: "none" }
  | { status: "working" }
  | { status: "ready" }
  | { status: "failed"; message: string };

function BackLink({ to }: { to: string }) {
  return (
    <Link
      to={to}
      className="-ml-1 flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground"
    >
      <ArrowLeft className="size-5" aria-hidden="true" />
      Back to project
    </Link>
  );
}

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function audioExtension(contentType: string): string {
  if (contentType === "audio/mp4") return "m4a";
  if (contentType === "audio/webm") return "webm";
  return contentType.split("/")[1] ?? "webm";
}

function uploadLabel(item: CaptureUpload, photoCount: number): string {
  if (item.kind === "audio") return "Uploading the voice note…";
  if (item.kind === "receipt") return "Uploading the receipt…";
  return `Uploading photo ${item.position + 1} of ${photoCount}…`;
}

export default function Capture() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { membership } = useAuth();
  const jobQuery = useJob(id);
  const recorder = useVoiceRecorder();

  const [audience, setAudience] = useState<"internal" | "client">("internal");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [receipt, setReceipt] = useState<PickedImage | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  const [sending, setSending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState("");

  const [transcription, setTranscription] = useState<TranscriptionState>({
    status: "none",
  });
  // The editable box and the raw text it started from — kept apart so a
  // "throw away your edits?" confirm only appears when they differ.
  const [transcriptText, setTranscriptText] = useState("");
  const [rawTranscript, setRawTranscript] = useState<string | null>(null);
  const [confirmingAudio, setConfirmingAudio] = useState<
    "rerecord" | "delete" | null
  >(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Made once when the screen opens. Together with the unique
  // idempotency_key column and the remembered capture id, this is what makes
  // a second capture impossible, however many times Send is tapped.
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const captureIdRef = useRef<string | null>(null);
  // Filenames that finished uploading, so "Try again" skips them.
  const uploadedRef = useRef(new Set<string>());
  // A fresh name per recording (voice-<uuid>.<ext>), so a re-record can
  // never collide with the old file in storage.
  const audioFilenameRef = useRef<string | null>(null);
  // Which recorded blob the preview pipeline already handled.
  const transcribedBlobRef = useRef<Blob | null>(null);

  const voiceEnabled = config.voiceEnabled && isRecordingSupported();
  const recState = recorder.state;
  const recording = recState.status === "recording";
  // Once an attempt has started, the files are part of a capture in the
  // database — adding or removing them here would lie about what was sent.
  const mediaLocked = attempted || sending;

  // The preview pipeline, once per recording: save the draft, upload the
  // audio, ask the API to transcribe it, and open the editable box. On any
  // failure the recording stays attached; Send works like before, and
  // processing transcribes on the server (the stored transcript is null).
  useEffect(() => {
    const job = jobQuery.data;
    if (recState.status !== "recorded") return;
    if (transcribedBlobRef.current === recState.blob) return;
    if (job === undefined || job === null || membership === null) return;
    transcribedBlobRef.current = recState.blob;

    // MediaRecorder reports types like "audio/webm;codecs=opus"; the
    // storage bucket and the API both want the plain type.
    const contentType =
      (recState.mimeType.split(";")[0] ?? "").trim() || "audio/webm";
    const filename = `voice-${crypto.randomUUID()}.${audioExtension(contentType)}`;
    audioFilenameRef.current = filename;

    const trimmedNote = note.trim();
    void (async () => {
      setTranscription({ status: "working" });
      setTranscriptText("");
      setRawTranscript(null);
      setConfirmingAudio(null);
      setAudioError(null);
      try {
        const captureId = await ensureDraftCapture(
          {
            organizationId: membership.organizationId,
            projectId: job.id,
            audience,
            noteText: trimmedNote === "" ? null : trimmedNote,
            idempotencyKey: idempotencyKeyRef.current,
          },
          captureIdRef.current,
        );
        captureIdRef.current = captureId;

        await uploadCaptureItem(
          {
            organizationId: membership.organizationId,
            projectId: job.id,
            captureId,
          },
          {
            kind: "audio",
            blob: recState.blob,
            contentType,
            filename,
            durationSeconds: recState.durationSeconds,
            position: 0,
          },
        );
        uploadedRef.current.add(filename);

        const { transcript } = await transcribeCapture(captureId);
        if (audioFilenameRef.current !== filename) return;
        if (transcript === null) {
          setTranscription({ status: "failed", message: TRANSCRIBE_UNAVAILABLE });
          return;
        }
        setTranscriptText(transcript);
        setRawTranscript(transcript);
        setTranscription({ status: "ready" });
      } catch (caught) {
        if (audioFilenameRef.current !== filename) return;
        setTranscription({
          status: "failed",
          message:
            caught instanceof ApiError
              ? caught.message
              : friendlyRpcError(caught),
        });
      }
    })();
  }, [recState, jobQuery.data, membership, audience, note]);

  const backTo = id === undefined ? "/projects" : `/projects/${id}`;

  if (jobQuery.isPending) {
    return (
      <div className="mx-auto w-full max-w-lg">
        <BackLink to={backTo} />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Loading project…
        </div>
      </div>
    );
  }

  if (jobQuery.isError) {
    return (
      <div className="mx-auto w-full max-w-lg">
        <BackLink to={backTo} />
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
      <div className="mx-auto w-full max-w-lg">
        <BackLink to="/projects" />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Project not found.
        </div>
      </div>
    );
  }

  const transcribing = transcription.status === "working";
  // With the box open, Send needs words in it, whatever else is attached:
  // what's in the box is exactly what gets sent, never a silent fallback to
  // the raw transcript the crew member cleared.
  const transcriptMissing =
    recState.status === "recorded" &&
    transcription.status === "ready" &&
    transcriptText.trim() === "";
  const transcriptEdited =
    transcription.status === "ready" &&
    rawTranscript !== null &&
    transcriptText !== rawTranscript;

  const hasContent =
    note.trim() !== "" ||
    recState.status === "recorded" ||
    photos.length > 0 ||
    receipt !== null;
  const canSend =
    hasContent && !sending && !recording && !transcribing && !transcriptMissing;

  function buildUploads(): CaptureUpload[] {
    const uploads: CaptureUpload[] = [];
    if (recState.status === "recorded") {
      const contentType =
        (recState.mimeType.split(";")[0] ?? "").trim() || "audio/webm";
      uploads.push({
        kind: "audio",
        blob: recState.blob,
        contentType,
        // The preview pipeline named and usually already uploaded this
        // file; Send only re-uploads it when that upload failed.
        filename:
          audioFilenameRef.current ?? `voice.${audioExtension(contentType)}`,
        durationSeconds: recState.durationSeconds,
        position: 0,
      });
    }
    photos.forEach((photo, index) => {
      uploads.push({
        kind: "photo",
        blob: photo.blob,
        contentType: "image/jpeg",
        filename: `${photo.localId}.jpg`,
        durationSeconds: null,
        position: index,
      });
    });
    if (receipt !== null) {
      uploads.push({
        kind: "receipt",
        blob: receipt.blob,
        contentType: "image/jpeg",
        filename: `${receipt.localId}.jpg`,
        durationSeconds: null,
        position: 0,
      });
    }
    return uploads;
  }

  async function handleSend() {
    if (job === null || membership === null || sending) return;
    const trimmedNote = note.trim();
    const uploads = buildUploads();
    const totalSteps = uploads.length + 2;
    let doneSteps = 0;
    const showStep = (label: string) => {
      setPhase(label);
      setProgress(Math.round((doneSteps / totalSteps) * 100));
    };

    setSendError(null);
    setSending(true);
    setAttempted(true);
    try {
      showStep("Saving the update…");
      const captureId = await ensureDraftCapture(
        {
          organizationId: membership.organizationId,
          projectId: job.id,
          audience,
          noteText: trimmedNote === "" ? null : trimmedNote,
          idempotencyKey: idempotencyKeyRef.current,
        },
        captureIdRef.current,
      );
      captureIdRef.current = captureId;
      doneSteps += 1;

      for (const item of uploads) {
        showStep(uploadLabel(item, photos.length));
        if (!uploadedRef.current.has(item.filename)) {
          await uploadCaptureItem(
            {
              organizationId: membership.organizationId,
              projectId: job.id,
              captureId,
            },
            item,
          );
          uploadedRef.current.add(item.filename);
        }
        doneSteps += 1;
      }

      showStep("Sending…");
      await submitCapture(
        captureId,
        recState.status === "recorded" && transcription.status === "ready"
          ? transcriptText.trim()
          : undefined,
      );
      setProgress(100);
      await navigate(`/projects/${job.id}`);
    } catch (caught) {
      // Everything stays on screen; "Try again" reuses the same capture and
      // skips the files that already made it.
      setSendError(
        caught instanceof ApiError ? caught.message : friendlyRpcError(caught),
      );
      setSending(false);
    }
  }

  // The server half of deleting or re-recording: the audio row, its file
  // and the transcript all go. Local state follows only when that worked —
  // otherwise stale audio would ride along with the next Send.
  async function removeRecording(): Promise<boolean> {
    setConfirmingAudio(null);
    setAudioError(null);
    if (captureIdRef.current !== null) {
      try {
        await deleteCaptureAudio(captureIdRef.current);
      } catch (caught) {
        setAudioError(
          caught instanceof ApiError
            ? caught.message
            : friendlyRpcError(caught),
        );
        return false;
      }
    }
    if (audioFilenameRef.current !== null) {
      uploadedRef.current.delete(audioFilenameRef.current);
      audioFilenameRef.current = null;
    }
    setTranscription({ status: "none" });
    setTranscriptText("");
    setRawTranscript(null);
    recorder.discard();
    return true;
  }

  async function handleRerecord(): Promise<void> {
    if (await removeRecording()) {
      await recorder.start();
    }
  }

  function requestRerecord(): void {
    if (transcriptEdited) setConfirmingAudio("rerecord");
    else void handleRerecord();
  }

  function requestDeleteRecording(): void {
    if (transcriptEdited) setConfirmingAudio("delete");
    else void removeRecording();
  }

  async function handlePickPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    setPickError(null);
    const room = MAX_PHOTOS - photos.length;
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        const blob = await resizeImageToJpeg(file);
        const picked: PickedImage = {
          localId: crypto.randomUUID(),
          blob,
          previewUrl: URL.createObjectURL(blob),
        };
        setPhotos((previous) =>
          previous.length >= MAX_PHOTOS ? previous : [...previous, picked],
        );
      } catch (caught) {
        setPickError(
          caught instanceof Error ? caught.message : friendlyRpcError(caught),
        );
      }
    }
    if (files.length > room) {
      setPickError(`Up to ${MAX_PHOTOS} photos per update.`);
    }
  }

  async function handlePickReceipt(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    setPickError(null);
    try {
      const blob = await resizeImageToJpeg(file);
      if (receipt !== null) URL.revokeObjectURL(receipt.previewUrl);
      setReceipt({
        localId: crypto.randomUUID(),
        blob,
        previewUrl: URL.createObjectURL(blob),
      });
    } catch (caught) {
      setPickError(
        caught instanceof Error ? caught.message : friendlyRpcError(caught),
      );
    }
  }

  function removePhoto(photo: PickedImage) {
    URL.revokeObjectURL(photo.previewUrl);
    setPhotos((previous) =>
      previous.filter((item) => item.localId !== photo.localId),
    );
  }

  function removeReceipt() {
    if (receipt !== null) URL.revokeObjectURL(receipt.previewUrl);
    setReceipt(null);
  }

  const pickTileClass = cn(
    "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed bg-card text-sm font-semibold text-foreground/80 active:bg-secondary",
    mediaLocked && "pointer-events-none opacity-50",
  );

  return (
    <div className="mx-auto flex min-h-full w-full max-w-lg flex-col pb-4">
      <header className="mb-4">
        <BackLink to={`/projects/${job.id}`} />
        <h1 className="text-xl font-bold text-foreground">New update</h1>
        <p className="text-sm text-muted-foreground">{job.name}</p>
      </header>

      <div className="grid grid-cols-2 gap-1 rounded-full bg-secondary p-1">
        {(
          [
            ["internal", "Internal"],
            ["client", "Client update"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setAudience(value)}
            className={cn(
              "min-h-11 rounded-full text-sm font-semibold",
              audience === value
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        {audience === "internal"
          ? "Internal — only your team can see it."
          : "Client update — your client can see it once the owner approves."}
      </p>

      {voiceEnabled && (
        <div className="flex flex-col items-center py-6">
          {recState.status !== "recorded" ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (recording) recorder.stop();
                  else void recorder.start();
                }}
                disabled={mediaLocked}
                aria-label={recording ? "Stop recording" : "Start recording"}
                className={cn(
                  "flex size-28 items-center justify-center rounded-full shadow-lg transition-colors disabled:opacity-50",
                  recording
                    ? "animate-pulse bg-red-500 text-white"
                    : "bg-primary text-primary-foreground active:opacity-90",
                )}
              >
                {recording ? (
                  <Square className="size-10 fill-current" aria-hidden="true" />
                ) : (
                  <Mic className="size-12" aria-hidden="true" />
                )}
              </button>
              <p className="mt-3 text-lg font-semibold tabular-nums text-foreground">
                {recState.status === "recording"
                  ? formatClock(recState.seconds)
                  : "Tap to record"}
              </p>
              <p className="text-sm text-muted-foreground">
                {recording ? "Tap to stop" : "Say what happened on site"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Keep the screen on while recording.
              </p>
              {recState.status === "denied" && (
                <p
                  role="alert"
                  className="mt-2 text-center text-sm font-medium text-destructive"
                >
                  Microphone access is blocked — allow it in your browser
                  settings, or type a note instead.
                </p>
              )}
            </>
          ) : (
            <div className="w-full">
              <div className="rounded-2xl border bg-card p-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
                    <Check className="size-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      Voice note recorded ·{" "}
                      {formatClock(recState.durationSeconds)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {transcribing ? "Transcribing…" : "Ready to send"}
                    </p>
                  </div>
                  {!mediaLocked && (
                    <>
                      <button
                        type="button"
                        onClick={requestRerecord}
                        disabled={transcribing}
                        aria-label="Record again"
                        className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary disabled:opacity-50"
                      >
                        <RotateCcw className="size-5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={requestDeleteRecording}
                        disabled={transcribing}
                        aria-label="Delete recording"
                        className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary disabled:opacity-50"
                      >
                        <Trash2 className="size-5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
                <audio controls src={recState.url} className="mt-3 w-full" />
                {confirmingAudio !== null && (
                  <div className="mt-3 rounded-xl bg-secondary p-3">
                    <p className="text-sm font-medium text-foreground">
                      {confirmingAudio === "rerecord"
                        ? "Record again? This replaces the recording and the text you fixed."
                        : "Delete the recording? The text you fixed goes with it."}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        className="rounded-full"
                        onClick={() =>
                          confirmingAudio === "rerecord"
                            ? void handleRerecord()
                            : void removeRecording()
                        }
                      >
                        {confirmingAudio === "rerecord"
                          ? "Record again"
                          : "Delete"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        onClick={() => setConfirmingAudio(null)}
                      >
                        Keep it
                      </Button>
                    </div>
                  </div>
                )}
                {audioError !== null && (
                  <p
                    role="alert"
                    className="mt-2 text-sm font-medium text-destructive"
                  >
                    {audioError}
                  </p>
                )}
                {transcription.status === "failed" && (
                  <p
                    role="alert"
                    className="mt-2 text-sm font-medium text-destructive"
                  >
                    {transcription.message}
                  </p>
                )}
              </div>

              {transcription.status === "ready" && (
                <div className="mt-3">
                  <label
                    htmlFor="capture-transcript"
                    className="text-sm font-medium text-foreground"
                  >
                    Check what we heard. Fix anything that's wrong.
                  </label>
                  <Textarea
                    id="capture-transcript"
                    rows={4}
                    value={transcriptText}
                    onChange={(event) => setTranscriptText(event.target.value)}
                    className="mt-2"
                  />
                  {transcriptMissing && (
                    <p
                      role="alert"
                      className="mt-1.5 text-sm font-medium text-destructive"
                    >
                      Type what you said, or delete the recording.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <section className={voiceEnabled ? "" : "mt-5"}>
        <label htmlFor="capture-note" className={SECTION_LABEL_CLASS}>
          Note
        </label>
        <Textarea
          id="capture-note"
          rows={3}
          placeholder="Type what happened on site…"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="mt-2"
        />
        <p className="mt-1.5 text-xs text-muted-foreground">
          Tip: the microphone on your phone's keyboard types as you speak.
        </p>
      </section>

      <section className="mt-5">
        <h2 className={SECTION_LABEL_CLASS}>Photos</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label htmlFor="capture-take" className={pickTileClass}>
            <Camera className="size-5 text-muted-foreground" aria-hidden="true" />
            Take photo
          </label>
          <label htmlFor="capture-choose" className={pickTileClass}>
            <ImagePlus
              className="size-5 text-muted-foreground"
              aria-hidden="true"
            />
            Choose photos
          </label>
        </div>
        <input
          id="capture-take"
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          disabled={mediaLocked || photos.length >= MAX_PHOTOS}
          onChange={(event) => void handlePickPhotos(event)}
        />
        <input
          id="capture-choose"
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          disabled={mediaLocked || photos.length >= MAX_PHOTOS}
          onChange={(event) => void handlePickPhotos(event)}
        />
        {photos.length > 0 && (
          <div className="mt-2.5 grid grid-cols-4 gap-2">
            {photos.map((photo, index) => (
              <div key={photo.localId} className="relative">
                <img
                  src={photo.previewUrl}
                  alt={`Photo ${index + 1}`}
                  className="aspect-square w-full rounded-xl object-cover"
                />
                {!mediaLocked && (
                  <button
                    type="button"
                    onClick={() => removePhoto(photo)}
                    aria-label={`Remove photo ${index + 1}`}
                    className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-foreground text-background shadow"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-5">
        <h2 className={SECTION_LABEL_CLASS}>Receipt</h2>
        {receipt === null ? (
          <>
            <label
              htmlFor="capture-receipt"
              className={cn(pickTileClass, "mt-2")}
            >
              <ReceiptText
                className="size-5 text-muted-foreground"
                aria-hidden="true"
              />
              Snap a receipt
            </label>
            <input
              id="capture-receipt"
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={mediaLocked}
              onChange={(event) => void handlePickReceipt(event)}
            />
          </>
        ) : (
          <div className="mt-2 flex items-center gap-3 rounded-2xl border bg-card p-3">
            <img
              src={receipt.previewUrl}
              alt="Receipt"
              className="size-14 rounded-xl object-cover"
            />
            <p className="flex-1 text-sm font-medium text-foreground">
              Receipt added
            </p>
            {!mediaLocked && (
              <button
                type="button"
                onClick={removeReceipt}
                aria-label="Remove receipt"
                className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
              >
                <Trash2 className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </section>

      <div className="mt-auto space-y-3 pt-6">
        {pickError !== null && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {pickError}
          </p>
        )}
        {sendError !== null && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {sendError}
          </p>
        )}
        {sending && (
          <div>
            <Progress value={progress} className="h-1.5" />
            <p className="mt-1.5 text-center text-xs text-muted-foreground">
              {phase}
            </p>
          </div>
        )}
        <Button
          size="lg"
          disabled={!canSend}
          onClick={() => void handleSend()}
          className="h-14 w-full gap-2 rounded-full text-base font-semibold"
        >
          <Send className="size-5" aria-hidden="true" />
          {sendError === null ? "Send" : "Try again"}
        </Button>
      </div>
    </div>
  );
}
