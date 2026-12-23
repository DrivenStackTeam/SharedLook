import { healthResponseSchema } from "@sharedlook/shared";
import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";

import { createPlatformRouter } from "./platform";
import type { AdminClient } from "./supabase";
import { createWorkspacesRouter } from "./workspaces";

export function createApp({
  webOrigin,
  supabase,
}: {
  webOrigin: string;
  supabase: AdminClient;
}) {
  const app = express();

  // Railway sits one proxy in front of us. Without this, every request
  // looks like it comes from the proxy and the rate limits see one IP.
  app.set("trust proxy", 1);

  app.use(cors({ origin: webOrigin }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json(healthResponseSchema.parse({ ok: true }));
  });

  app.use(createWorkspacesRouter(supabase));
  app.use(createPlatformRouter(supabase));

  // Express's own fallback answers with an HTML error page; the web app
  // expects { error } JSON everywhere. Exactly four parameters make Express
  // treat this as the error handler. Only the message is logged — request
  // bodies here can carry passwords.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === "object" &&
      err !== null &&
      "status" in err &&
      typeof err.status === "number" &&
      err.status >= 400 &&
      err.status < 600
        ? err.status
        : 500;
    // A thrown error marked expose carries a message written for the caller
    // (the database functions' own refusals); everything else stays generic.
    const expose =
      typeof err === "object" &&
      err !== null &&
      "expose" in err &&
      err.expose === true &&
      err instanceof Error;
    console.error("API error:", err instanceof Error ? err.message : String(err));
    res.status(status).json({
      error: expose ? err.message : "Something went wrong — please try again.",
    });
  });

  return app;
}
