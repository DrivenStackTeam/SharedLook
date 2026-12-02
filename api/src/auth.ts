import type { User } from "@supabase/supabase-js";
import type { NextFunction, Request, Response } from "express";

import type { AdminClient } from "./supabase";

// What requireAuth leaves on res.locals for the handlers behind it.
export interface AuthedLocals {
  user: User;
}

// Verifies the caller's Supabase access token from the Authorization header.
// The token is passed to Supabase for verification and never logged.
export function requireAuth(supabase: AdminClient) {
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
      res.status(401).json({ error: "Sign in to do this." });
      return;
    }

    const { data, error } = await supabase.auth.getUser(token);
    if (error !== null || data.user === null) {
      res.status(401).json({ error: "Sign in to do this." });
      return;
    }

    res.locals.user = data.user;
    next();
  };
}
