import { Router, type Request, type Response } from "express";

import { requireAuth, type AuthedLocals } from "./auth";
import type { AdminClient } from "./supabase";

const GENERIC_ERROR = "Something went wrong — please try again.";
const NOT_FOUND_ERROR = "Update not found.";
const ALREADY_SENT_ERROR = "This update was already sent.";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The phone calls this once the draft row and its files are in place: the
// flip from draft to pending, then onSubmitted kicks off processing without
// being awaited (index.ts wires the real processor; tests pass nothing).
export function capturesRouter(
  supabase: AdminClient,
  onSubmitted: (captureId: string) => void = () => {},
): Router {
  const router = Router();

  router.post(
    "/captures/:id/submit",
    requireAuth(supabase),
    async (req: Request, res: Response<unknown, AuthedLocals>) => {
      const caller = res.locals.user;

      // An id that isn't a uuid can't exist; without this check Postgres
      // would refuse the cast and the answer would be an opaque 500.
      const idParam: unknown = req.params["id"];
      const captureId = typeof idParam === "string" ? idParam : "";
      if (!UUID_PATTERN.test(captureId)) {
        res.status(404).json({ error: NOT_FOUND_ERROR });
        return;
      }

      const found = await supabase
        .from("captures")
        .select("id, organization_id, project_id, author_id, status, note_text")
        .eq("id", captureId)
        .maybeSingle();
      if (found.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      // Missing and not-yours get the same answer, so the response can't be
      // used to probe which captures exist. Submitting is author-only, the
      // same rule RLS applies to drafts.
      if (found.data === null || found.data.author_id !== caller.id) {
        res.status(404).json({ error: NOT_FOUND_ERROR });
        return;
      }
      const capture = found.data;

      if (capture.status !== "draft") {
        res.status(409).json({ error: ALREADY_SENT_ERROR });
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

  return router;
}
