import { healthResponseSchema } from "@sharedlook/shared";
import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";

import type { AdminClient } from "./supabase";

export function createApp({
  webOrigin,
  supabase,
}: {
  webOrigin: string;
  supabase: AdminClient;
}) {
  // The admin client is unused while the foodservice routes are being built;
  // the routers that need it (links, invitations, platform) plug in here.
  void supabase;

  const app = express();

  // Railway sits one proxy in front of us. Without this, every request
  // looks like it comes from the proxy and the rate limits see one IP.
  app.set("trust proxy", 1);

  app.use(cors({ origin: webOrigin }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json(healthResponseSchema.parse({ ok: true }));
  });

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
    console.error("API error:", err instanceof Error ? err.message : String(err));
    res.status(status).json({ error: "Something went wrong — please try again." });
  });

  return app;
}
