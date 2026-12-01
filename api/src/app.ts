import cors from "cors";
import express from "express";
import { healthResponseSchema } from "@sharedlook/shared";

export function createApp(webOrigin: string) {
  const app = express();

  app.use(cors({ origin: webOrigin }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json(healthResponseSchema.parse({ ok: true }));
  });

  return app;
}
