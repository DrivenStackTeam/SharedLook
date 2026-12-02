import { newTeammateSchema } from "@sharedlook/shared";
import { isAuthApiError } from "@supabase/supabase-js";
import { Router, type Request, type Response } from "express";

import { requireAuth, type AuthedLocals } from "./auth";
import type { AdminClient } from "./supabase";
import { generateTempPassword } from "./temp-password";

const GENERIC_ERROR = "Something went wrong — please try again.";

// The owner adds a crew or office member and gets a temporary password back.
// Membership writes only happen here: the browser's key can't write the
// memberships table at all.
export function teammatesRouter(supabase: AdminClient): Router {
  const router = Router();

  router.post(
    "/teammates",
    requireAuth(supabase),
    async (req: Request, res: Response<unknown, AuthedLocals>) => {
      const caller = res.locals.user;

      const parsed = newTeammateSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message ?? "Invalid request." });
        return;
      }
      const { organizationId, fullName, email, role } = parsed.data;

      // Explicit ownership check: the admin client bypasses RLS, so nothing
      // else stands between this endpoint and another company's data.
      const membership = await supabase
        .from("memberships")
        .select("role")
        .eq("organization_id", organizationId)
        .eq("user_id", caller.id)
        .maybeSingle();
      if (membership.error !== null) {
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      // Same answer for "not a member" and "member but not owner", so the
      // response can't be used to probe which organizations exist.
      if (membership.data?.role !== "owner") {
        res.status(403).json({ error: "Only the owner can add teammates." });
        return;
      }

      const temporaryPassword = generateTempPassword();
      const created = await supabase.auth.admin.createUser({
        email,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName, must_change_password: true },
      });
      if (created.error !== null) {
        // Adding an existing account to a second company comes later.
        if (
          isAuthApiError(created.error) &&
          (created.error.code === "email_exists" || created.error.status === 422)
        ) {
          res.status(409).json({ error: "This email already has an account" });
          return;
        }
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }
      const newUser = created.data.user;

      const inserted = await supabase.from("memberships").insert({
        organization_id: organizationId,
        user_id: newUser.id,
        role,
        full_name: fullName,
        email: newUser.email ?? email,
      });
      if (inserted.error !== null) {
        // Don't leave a login that belongs to no company: a retry would then
        // hit the 409 above even though no teammate was ever added.
        await supabase.auth.admin.deleteUser(newUser.id);
        res.status(500).json({ error: GENERIC_ERROR });
        return;
      }

      // The temporary password lives only in this response — shown once in
      // the browser, never stored or logged on our side. GoTrue lowercases
      // emails, so return the account's version, not the typed one.
      res.set("Cache-Control", "no-store").status(201).json({
        email: newUser.email ?? email,
        temporaryPassword,
      });
    },
  );

  return router;
}
