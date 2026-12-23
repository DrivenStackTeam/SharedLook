import type { NextFunction, Request, Response } from "express";

import type { AuthedLocals } from "./auth";
import type { AdminClient } from "./supabase";

// Everyone who isn't a signed-in platform admin gets this same 404 — signed
// out, bad token, ordinary user — so the admin routes don't reveal they
// exist, who is an admin, or why a call was refused.
const NOT_FOUND = { error: "Not found." } as const;

export function requirePlatformAdmin(supabase: AdminClient) {
  return async (
    req: Request,
    res: Response<{ error: string }, AuthedLocals>,
    next: NextFunction,
  ): Promise<void> => {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ")
      ? header.slice("Bearer ".length)
      : undefined;
    if (token === undefined || token === "") {
      res.status(404).json(NOT_FOUND);
      return;
    }

    const { data, error } = await supabase.auth.getUser(token);
    if (error !== null || data.user === null) {
      res.status(404).json(NOT_FOUND);
      return;
    }

    const adminRow = await supabase
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (adminRow.error !== null) {
      next(new Error(`platform_admins lookup failed: ${adminRow.error.message}`));
      return;
    }
    if (adminRow.data === null) {
      res.status(404).json(NOT_FOUND);
      return;
    }

    res.locals.user = data.user;
    next();
  };
}
