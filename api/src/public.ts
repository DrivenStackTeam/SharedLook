import { clientMessageSchema, type ClientView } from "@sharedlook/shared";
import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";

import type { AdminClient } from "./supabase";

const GENERIC_ERROR = "Something went wrong — please try again.";
const NOT_FOUND_ERROR = "We couldn't find that link.";
const DAILY_LIMIT_ERROR = "Too many messages today. Please call or text instead.";
const RATE_LIMIT_ERROR = "Too many requests — wait a minute and try again.";

// Tokens are 32 random bytes hex-encoded by the database. Anything else
// can't exist, and skipping the lookup keeps the answer identical to a
// miss. 50 messages a day is far beyond any real homeowner and cheap to
// check; the per-minute limiters below stop bursts, this stops a drip.
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const DAILY_MESSAGE_LIMIT = 50;
const SIGNED_URL_TTL_SECONDS = 3600;

function tokenOf(req: Request): string {
  const param: unknown = req.params["token"];
  return typeof param === "string" ? param : "";
}

// The homeowner's link page. No login — the token is the whole credential —
// so these routes never trust the caller: the same 404 for unknown, revoked
// and malformed tokens, strict rate limits, and one allow-list function
// (toClientView) deciding every field that can leave.
export function publicRouter(supabase: AdminClient): Router {
  const router = Router();

  // A shared link must never sit in a cache. Scoped to /public so the rest
  // of the API is untouched; runs before the limiters so 429s carry it too.
  router.use("/public", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  const getLimiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    message: { error: RATE_LIMIT_ERROR },
  });

  // "5 a minute per IP and token" as two stacked limiters: one IP can't
  // spray many tokens, and many IPs can't pile onto one token.
  const postIpLimiter = rateLimit({
    windowMs: 60_000,
    limit: 5,
    message: { error: RATE_LIMIT_ERROR },
  });
  const postTokenLimiter = rateLimit({
    windowMs: 60_000,
    limit: 5,
    message: { error: RATE_LIMIT_ERROR },
    keyGenerator: (req) => `token:${tokenOf(req)}`,
  });

  router.get("/public/c/:token", getLimiter, async (req, res) => {
    const link = await findActiveLink(supabase, tokenOf(req));
    if (link === "error") {
      res.status(500).json({ error: GENERIC_ERROR });
      return;
    }
    if (link === null) {
      res.status(404).json({ error: NOT_FOUND_ERROR });
      return;
    }

    const view = await toClientView(supabase, link.projectId);
    if (view === null) {
      res.status(500).json({ error: GENERIC_ERROR });
      return;
    }
    res.json(view);
  });

  router.post(
    "/public/c/:token/messages",
    postIpLimiter,
    postTokenLimiter,
    async (req, res) => {
      // Link first, body second: a bad body on a dead link still gets the
      // 404, so responses can't be used to probe which tokens exist.
      const link = await findActiveLink(supabase, tokenOf(req));
      if (link === "error") {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      if (link === null) {
        res.status(404).json({ error: NOT_FOUND_ERROR });
        return;
      }

      const parsed = clientMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? "Type a message first.",
        });
        return;
      }

      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const recent = await supabase
        .from("client_messages")
        .select("id", { count: "exact", head: true })
        .eq("project_id", link.projectId)
        .gte("created_at", since);
      if (recent.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      if ((recent.count ?? 0) >= DAILY_MESSAGE_LIMIT) {
        res.status(429).json({ error: DAILY_LIMIT_ERROR });
        return;
      }

      const inserted = await supabase
        .from("client_messages")
        .insert({
          organization_id: link.organizationId,
          project_id: link.projectId,
          body: parsed.data.body,
        })
        .select("body, created_at")
        .single();
      if (inserted.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }

      // Best effort: the message is saved either way. No message text in the
      // summary — crew read all team activity, and the text is owner/office
      // only.
      const activity = await supabase.from("activity").insert({
        organization_id: link.organizationId,
        project_id: link.projectId,
        actor_id: null,
        type: "client_replied",
        summary: "Client replied",
        visibility: "team",
      });
      if (activity.error !== null) {
        console.error("activity insert failed:", activity.error.message);
      }

      res.status(201).json({
        body: inserted.data.body,
        createdAt: inserted.data.created_at,
      });
    },
  );

  return router;
}

// Unknown, revoked and malformed all come back null, and the routes turn
// null into one identical 404. Revoked is checked here, not in the query
// filter, so a revoked link truly takes the same path as a missing one.
async function findActiveLink(
  supabase: AdminClient,
  token: string,
): Promise<{ projectId: string; organizationId: string } | "error" | null> {
  if (!TOKEN_PATTERN.test(token)) return null;

  const found = await supabase
    .from("client_links")
    .select("project_id, organization_id, revoked_at")
    .eq("token", token)
    .maybeSingle();
  if (found.error !== null) return "error";
  if (found.data === null || found.data.revoked_at !== null) return null;
  return {
    projectId: found.data.project_id,
    organizationId: found.data.organization_id,
  };
}

// Every field the homeowner can ever see is built here and nowhere else.
// public.test.ts compares the response's keys to this exact shape, so a new
// field fails the build until someone consciously allows it. Nothing here
// reads expenses, captures (beyond the photo check), transcripts, proposed
// changes, activity, staff names or the client's own contact details.
export async function toClientView(
  supabase: AdminClient,
  projectId: string,
): Promise<ClientView | null> {
  const project = await supabase
    .from("projects")
    .select("name, target_date, organization_id")
    .eq("id", projectId)
    .maybeSingle();
  if (project.error !== null || project.data === null) return null;

  const organization = await supabase
    .from("organizations")
    .select("name")
    .eq("id", project.data.organization_id)
    .maybeSingle();
  if (organization.error !== null || organization.data === null) return null;

  const tasks = await supabase
    .from("tasks")
    .select("status")
    .eq("project_id", projectId);
  if (tasks.error !== null) return null;

  const updates = await supabase
    .from("client_updates")
    .select("body, published_at, photo_paths, capture_id")
    .eq("project_id", projectId)
    .order("published_at", { ascending: false });
  if (updates.error !== null) return null;

  const messages = await supabase
    .from("client_messages")
    .select("body, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });
  if (messages.error !== null) return null;

  // Only paths that are photo rows of the update's own capture get signed.
  // publish_client_update already enforces this on the way in; doing it
  // again here means a bad row can still never leak a receipt or audio file.
  const captureIds = [
    ...new Set(
      updates.data
        .map((update) => update.capture_id)
        .filter((id): id is string => id !== null),
    ),
  ];
  const photoPathsByCapture = new Map<string, Set<string>>();
  if (captureIds.length > 0) {
    const media = await supabase
      .from("capture_media")
      .select("capture_id, storage_path")
      .in("capture_id", captureIds)
      .eq("kind", "photo");
    if (media.error !== null) return null;
    for (const row of media.data) {
      const paths = photoPathsByCapture.get(row.capture_id) ?? new Set();
      paths.add(row.storage_path);
      photoPathsByCapture.set(row.capture_id, paths);
    }
  }

  const allowedPaths = (update: {
    capture_id: string | null;
    photo_paths: string[];
  }): string[] => {
    if (update.capture_id === null) return [];
    const photoRows = photoPathsByCapture.get(update.capture_id);
    if (photoRows === undefined) return [];
    return update.photo_paths.filter((path) => photoRows.has(path));
  };

  const allPaths = [...new Set(updates.data.flatMap(allowedPaths))];
  const signedByPath = new Map<string, string>();
  if (allPaths.length > 0) {
    const signed = await supabase.storage
      .from("captures")
      .createSignedUrls(allPaths, SIGNED_URL_TTL_SECONDS);
    if (signed.error !== null) return null;
    for (const item of signed.data) {
      if (
        typeof item.path === "string" &&
        item.path !== "" &&
        typeof item.signedUrl === "string" &&
        item.signedUrl !== ""
      ) {
        signedByPath.set(item.path, item.signedUrl);
      }
    }
  }

  return {
    companyName: organization.data.name,
    jobName: project.data.name,
    targetDate: project.data.target_date,
    progress: {
      done: tasks.data.filter((task) => task.status === "done").length,
      total: tasks.data.length,
    },
    updates: updates.data.map((update) => ({
      body: update.body,
      publishedAt: update.published_at,
      photos: allowedPaths(update)
        .map((path) => signedByPath.get(path))
        .filter((url): url is string => url !== undefined),
    })),
    messages: messages.data.map((message) => ({
      body: message.body,
      createdAt: message.created_at,
    })),
  };
}
