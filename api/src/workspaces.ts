import {
  activateWorkspaceBodySchema,
  normalizeActivationCode,
} from "@sharedlook/shared";
import { Router, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { hashActivationCode } from "./activation-codes";
import { requireAuth, type AuthedLocals } from "./auth";
import type { AdminClient } from "./supabase";

// One message for every rejection: a wrong code, someone else's workspace, a
// made-up workspace id and a reused code must all look identical from outside.
const INVALID = { error: "That code isn't valid." } as const;

const workspaceIdSchema = z.uuid();

export function createWorkspacesRouter(supabase: AdminClient) {
  const router = Router();

  // Counted before auth, so unauthenticated hammering is throttled too.
  const perIp = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many attempts — try again later." },
  });

  // Per signed-in user, so one person can't spray codes from many addresses.
  const perUser = rateLimit({
    windowMs: 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (_req, res) =>
      (res as Response<unknown, AuthedLocals>).locals.user.id,
    message: { error: "Too many attempts — try again later." },
  });

  router.post(
    "/workspaces/:id/activate",
    perIp,
    requireAuth(supabase),
    perUser,
    async (req, res: Response<unknown, AuthedLocals>) => {
      const workspaceId = workspaceIdSchema.safeParse(req.params["id"]);
      const body = activateWorkspaceBodySchema.safeParse(req.body);
      if (!workspaceId.success || !body.success) {
        res.status(400).json(INVALID);
        return;
      }

      const normalized = normalizeActivationCode(body.data.code);
      if (normalized === "") {
        res.status(400).json(INVALID);
        return;
      }

      // Only the hash travels to the database, matching how codes are stored.
      const hash = hashActivationCode(normalized);

      const { data, error } = await supabase.rpc("redeem_activation_code", {
        p_workspace: workspaceId.data,
        p_code_hash: `\\x${hash}`,
        p_user: res.locals.user.id,
      });
      if (error !== null) {
        // A database failure is a 500, not a quiet "invalid".
        throw new Error(`redeem_activation_code failed: ${error.message}`);
      }

      if (data === "ok") {
        res.json({ ok: true });
      } else {
        res.status(400).json(INVALID);
      }
    },
  );

  return router;
}
