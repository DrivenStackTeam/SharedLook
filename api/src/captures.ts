import { submitCaptureBodySchema } from "@sharedlook/shared";
import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";

import { requireAuth, type AuthedLocals } from "./auth";
import { loadContext } from "./processing/context";
import type { ProcessingDeps } from "./processing/deps";
import { transcribe, transcriptionHint } from "./processing/transcribe";
import type { AdminClient } from "./supabase";

const GENERIC_ERROR = "Something went wrong — please try again.";
const NOT_FOUND_ERROR = "Update not found.";
const ALREADY_SENT_ERROR = "This update was already sent.";
const NO_AUDIO_ERROR = "Record a voice note first.";
const TRANSCRIBE_FAILED_ERROR =
  "We couldn't transcribe the voice note — you can type it instead.";
const TRANSCRIBE_LIMIT_ERROR =
  "Too many voice notes this hour — wait a bit and try again.";
const TRANSCRIPT_TOO_LONG_ERROR =
  "The transcript is too long — shorten it and send again.";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// What the transcribe step needs beyond the admin client. index.ts passes
// the real processing deps; tests hand in fakes.
export type CaptureAiDeps = Pick<
  ProcessingDeps,
  "openai" | "config" | "recordAiRun"
>;

const CAPTURE_COLUMNS =
  "id, organization_id, project_id, author_id, status, note_text, audience, client_timezone, submitted_at";

interface OwnDraft {
  id: string;
  organization_id: string;
  project_id: string;
  author_id: string | null;
  status: string;
  note_text: string | null;
  audience: string;
  client_timezone: string | null;
  submitted_at: string | null;
}

// The check every capture endpoint starts with: the id must be the caller's
// own draft. Writes the error response itself and returns null, so handlers
// just stop. Missing and not-yours get the same 404, so the response can't
// be used to probe which captures exist — the rule RLS applies to drafts.
async function findOwnDraft(
  supabase: AdminClient,
  req: Request,
  res: Response<unknown, AuthedLocals>,
): Promise<OwnDraft | null> {
  // An id that isn't a uuid can't exist; without this check Postgres
  // would refuse the cast and the answer would be an opaque 500.
  const idParam: unknown = req.params["id"];
  const captureId = typeof idParam === "string" ? idParam : "";
  if (!UUID_PATTERN.test(captureId)) {
    res.status(404).json({ error: NOT_FOUND_ERROR });
    return null;
  }

  const found = await supabase
    .from("captures")
    .select(CAPTURE_COLUMNS)
    .eq("id", captureId)
    .maybeSingle();
  if (found.error !== null) {
    res.status(500).json({ error: GENERIC_ERROR });
    return null;
  }
  if (found.data === null || found.data.author_id !== res.locals.user.id) {
    res.status(404).json({ error: NOT_FOUND_ERROR });
    return null;
  }
  if (found.data.status !== "draft") {
    res.status(409).json({ error: ALREADY_SENT_ERROR });
    return null;
  }
  return found.data;
}

// All audio rows of a capture, newest recording first. More than one can
// exist briefly when a re-record uploads before the old one is cleaned up.
async function audioRowsOf(supabase: AdminClient, captureId: string) {
  const audio = await supabase
    .from("capture_media")
    .select("id, storage_path, created_at")
    .eq("capture_id", captureId)
    .eq("kind", "audio");
  if (audio.error !== null) return null;
  return [...audio.data].sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
  );
}

// Removes the given audio rows and their files. True on success.
async function removeAudio(
  supabase: AdminClient,
  rows: { id: string; storage_path: string }[],
): Promise<boolean> {
  if (rows.length === 0) return true;
  const files = await supabase.storage
    .from("captures")
    .remove(rows.map((row) => row.storage_path));
  if (files.error !== null) return false;
  const deleted = await supabase
    .from("capture_media")
    .delete()
    .in(
      "id",
      rows.map((row) => row.id),
    );
  return deleted.error === null;
}

// The phone calls submit once the draft row and its files are in place: the
// flip from draft to pending, then onSubmitted kicks off processing without
// being awaited (index.ts wires the real processor; tests pass nothing).
// transcribe and the audio delete serve the preview step before that.
export function capturesRouter(
  supabase: AdminClient,
  onSubmitted: (captureId: string) => void = () => {},
  ai: CaptureAiDeps = {
    openai: null,
    config: {
      anthropicModel: "",
      anthropicInputUsdPerMtok: 0,
      anthropicOutputUsdPerMtok: 0,
      transcribeModel: "",
      transcribeUsdPerMinute: 0,
    },
    recordAiRun: () => Promise.resolve(),
  },
): Router {
  const router = Router();

  router.post(
    "/captures/:id/submit",
    requireAuth(supabase),
    async (req: Request, res: Response<unknown, AuthedLocals>) => {
      const caller = res.locals.user;

      const capture = await findOwnDraft(supabase, req, res);
      if (capture === null) return;
      const captureId = capture.id;

      // The corrected transcript rides in the submit body: the browser has
      // no grant on captures.transcript, so the API (service role) writes it.
      const body = submitCaptureBodySchema.safeParse(req.body ?? {});
      if (!body.success) {
        res.status(400).json({ error: TRANSCRIPT_TOO_LONG_ERROR });
        return;
      }

      // An empty capture has nothing to process. Any attached file counts,
      // a receipt included — a receipt-only update is the expense flow.
      const media = await supabase
        .from("capture_media")
        .select("kind")
        .eq("capture_id", captureId);
      if (media.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      const hasNote =
        capture.note_text !== null && capture.note_text.trim() !== "";
      if (!hasNote && media.data.length === 0) {
        res.status(400).json({
          error: "Add a note, a voice note, or a photo before sending.",
        });
        return;
      }

      // The corrected transcript, saved before the flip so processing reads
      // the crew's words, not the model's. Only with a recording attached —
      // a transcript without audio would read as words nobody spoke — and
      // never an empty string, which would survive as a fake transcript.
      const hasAudio = media.data.some((row) => row.kind === "audio");
      const transcript = body.data.transcript ?? "";
      if (transcript !== "" && hasAudio) {
        const saved = await supabase
          .from("captures")
          .update({ transcript })
          .eq("id", captureId);
        if (saved.error !== null) {
          res.status(500).json({ error: GENERIC_ERROR });
          return;
        }
      }

      // The write that matters: checked and changed in one statement, so two
      // racing submits can't both win. The checks above only exist to give
      // clear error messages.
      const claimed = await supabase
        .from("captures")
        .update({ status: "pending", submitted_at: new Date().toISOString() })
        .eq("id", captureId)
        .eq("status", "draft")
        .select("id")
        .maybeSingle();
      if (claimed.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      if (claimed.data === null) {
        res.status(409).json({ error: ALREADY_SENT_ERROR });
        return;
      }

      // Best effort from here on: the capture is already pending, and failing
      // the request now would only make the phone retry into a 409. The feed
      // entry is a nicety; Phase 4 keys off the status, not the activity.
      const membership = await supabase
        .from("memberships")
        .select("full_name")
        .eq("organization_id", capture.organization_id)
        .eq("user_id", caller.id)
        .maybeSingle();
      const name = membership.data?.full_name ?? "A teammate";

      const activity = await supabase.from("activity").insert({
        organization_id: capture.organization_id,
        project_id: capture.project_id,
        actor_id: caller.id,
        capture_id: captureId,
        type: "capture_submitted",
        summary: `${name} sent an update`,
        visibility: "team",
      });
      if (activity.error !== null) {
        console.error("activity insert failed:", activity.error.message);
      }

      onSubmitted(captureId);

      res
        .set("Cache-Control", "no-store")
        .status(202)
        .json({ status: "pending" });
    },
  );

  // 30 an hour is far beyond honest use (each needs a fresh recording) and
  // caps what one account can spend on OpenAI. Mounted after requireAuth so
  // the key is the user, not the IP.
  const transcribeLimiter = rateLimit({
    windowMs: 60 * 60_000,
    limit: 30,
    message: { error: TRANSCRIBE_LIMIT_ERROR },
    keyGenerator: (_req, res) =>
      `user:${(res as Response<unknown, AuthedLocals>).locals.user.id}`,
  });

  // The preview step: transcribe the just-uploaded recording so the crew
  // can read and fix it before sending. Never logs the transcript.
  router.post(
    "/captures/:id/transcribe",
    requireAuth(supabase),
    transcribeLimiter,
    async (req: Request, res: Response<unknown, AuthedLocals>) => {
      const capture = await findOwnDraft(supabase, req, res);
      if (capture === null) return;

      const audioRows = await audioRowsOf(supabase, capture.id);
      if (audioRows === null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      if (audioRows.length === 0) {
        res.status(400).json({ error: NO_AUDIO_ERROR });
        return;
      }

      // Only the newest recording counts: a re-record uploads a fresh file,
      // and the transcription step reads exactly one audio row per capture.
      if (!(await removeAudio(supabase, audioRows.slice(1)))) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }

      // A transcript from an earlier recording must not outlive it — and
      // the transcription step skips captures that already have one.
      const cleared = await supabase
        .from("captures")
        .update({ transcript: null })
        .eq("id", capture.id);
      if (cleared.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }

      try {
        const context = await loadContext({ supabase }, capture);
        const transcript = await transcribe(
          { supabase, ...ai },
          {
            id: capture.id,
            organization_id: capture.organization_id,
            transcript: null,
          },
          transcriptionHint(context),
        );
        // null means no OPENAI_API_KEY: the run is recorded as skipped and
        // the phone shows its type-it-instead message.
        if (transcript !== null) {
          const saved = await supabase
            .from("captures")
            .update({ transcript })
            .eq("id", capture.id);
          if (saved.error !== null) {
            res.status(500).json({ error: GENERIC_ERROR });
            return;
          }
        }
        res.set("Cache-Control", "no-store").json({ transcript });
      } catch (err) {
        // Only the message — there is no transcript to leak on failure, and
        // transcribe() already stored the detail in ai_runs.
        console.error(
          "transcription failed:",
          err instanceof Error ? err.message : String(err),
        );
        res.status(502).json({ error: TRANSCRIBE_FAILED_ERROR });
      }
    },
  );

  // Removes the recording, its file and its transcript. Idempotent: deleting
  // a capture that has no audio just clears the transcript again.
  router.delete(
    "/captures/:id/audio",
    requireAuth(supabase),
    async (req: Request, res: Response<unknown, AuthedLocals>) => {
      const capture = await findOwnDraft(supabase, req, res);
      if (capture === null) return;

      const audioRows = await audioRowsOf(supabase, capture.id);
      if (audioRows === null || !(await removeAudio(supabase, audioRows))) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }

      const cleared = await supabase
        .from("captures")
        .update({ transcript: null })
        .eq("id", capture.id);
      if (cleared.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }

      res.set("Cache-Control", "no-store").json({ ok: true });
    },
  );

  return router;
}
