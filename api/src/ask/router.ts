// Ask.ai routes. Mounted only when ASK_ENABLED=true (app.ts skips this
// router entirely otherwise, so the paths 404). Reads go through the
// caller's user-scoped client; the admin client is used for nothing but
// token verification. Questions, answers and lookup results are never
// logged and never stored — only tokens, rounds and cost are.

import type Anthropic from "@anthropic-ai/sdk";
import { askBodySchema } from "@sharedlook/shared";
import express, { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import type OpenAI from "openai";
import { toFile } from "openai";

import { requireAuth, type AuthedLocals } from "../auth";
import type { ApiConfig } from "../config";
import { anthropicCostUsd } from "../processing/organize";
import type { AdminClient, UserClient } from "../supabase";
import { askClaude, type AskUsage } from "./agent";

export const ASK_FAILED_ERROR = "We couldn't answer that — please try again.";
export const ASK_LIMIT_ERROR =
  "Too many questions this hour — wait a bit and try again.";
const ASK_NO_AUDIO_ERROR = "Record a question first.";
const ASK_VOICE_UNAVAILABLE_ERROR =
  "Voice input isn't available — type your question instead.";
const ASK_TRANSCRIBE_FAILED_ERROR =
  "We couldn't hear that — try again, or type your question.";

// Speech is useless without the right file extension: the transcription
// model detects the format from the filename.
const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

export interface AskDeps {
  // For requireAuth only — Ask lookups never touch the admin client.
  admin: AdminClient;
  createUserClient: (accessToken: string) => UserClient;
  anthropic: Anthropic;
  // null while OPENAI_API_KEY is empty: the mic route answers with a plain
  // "type it instead" error and nothing else changes.
  openai: OpenAI | null;
  config: Pick<
    ApiConfig,
    | "anthropicModel"
    | "anthropicInputUsdPerMtok"
    | "anthropicOutputUsdPerMtok"
    | "transcribeModel"
  >;
}

export function askRouter(deps: AskDeps): Router {
  const router = Router();

  // One limiter for both routes: 20 an hour covers a demo generously and
  // caps what one account can spend. Mounted after requireAuth so the key
  // is the user, not the IP.
  const askLimiter = rateLimit({
    windowMs: 60 * 60_000,
    limit: 20,
    message: { error: ASK_LIMIT_ERROR },
    keyGenerator: (_req, res) =>
      `user:${(res as Response<unknown, AuthedLocals>).locals.user.id}`,
  });

  // Tokens, rounds and cost — never the question or the answer.
  const logUsage = (usage: AskUsage): void => {
    const cost = anthropicCostUsd(
      usage.inputTokens,
      usage.outputTokens,
      deps.config,
    );
    console.log(
      `ask: rounds=${String(usage.rounds)} input_tokens=${String(usage.inputTokens)} ` +
        `output_tokens=${String(usage.outputTokens)} cost_usd=${cost.toFixed(6)}`,
    );
  };

  router.post(
    "/ask",
    requireAuth(deps.admin),
    askLimiter,
    async (req: Request, res: Response<unknown, AuthedLocals>) => {
      res.set("Cache-Control", "no-store");

      const body = askBodySchema.safeParse(req.body ?? {});
      if (!body.success) {
        res
          .status(400)
          .json({ error: body.error.issues[0]?.message ?? "Invalid request." });
        return;
      }

      // requireAuth has already verified this exact header; it is re-read
      // here so the lookups run as the caller, under their own RLS.
      const header = req.headers.authorization;
      const token = header?.startsWith("Bearer ")
        ? header.slice("Bearer ".length)
        : "";
      if (token === "") {
        res.status(401).json({ error: "Sign in to do this." });
        return;
      }
      const db = deps.createUserClient(token);

      const usage: AskUsage = { inputTokens: 0, outputTokens: 0, rounds: 0 };
      try {
        const answer = await askClaude(
          { anthropic: deps.anthropic, config: deps.config, db },
          body.data,
          usage,
        );
        logUsage(usage);
        res.json(answer);
      } catch (err) {
        logUsage(usage);
        console.error(
          "ask failed:",
          err instanceof Error ? err.message : String(err),
        );
        res.status(502).json({ error: ASK_FAILED_ERROR });
      }
    },
  );

  // Speech to text for the Ask box. The audio arrives as the raw request
  // body, goes to the transcription model, and is thrown away — no capture
  // row, no storage upload, nothing kept.
  router.post(
    "/ask/transcribe",
    requireAuth(deps.admin),
    askLimiter,
    express.raw({ type: "audio/*", limit: "10mb" }),
    async (req: Request, res: Response<unknown, AuthedLocals>) => {
      res.set("Cache-Control", "no-store");

      // A non-audio content type leaves req.body unparsed by express.raw,
      // so this one check covers wrong type and empty recording alike.
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: ASK_NO_AUDIO_ERROR });
        return;
      }
      if (deps.openai === null) {
        res.status(502).json({ error: ASK_VOICE_UNAVAILABLE_ERROR });
        return;
      }

      const mime =
        (req.headers["content-type"] ?? "audio/webm").split(";")[0]?.trim() ??
        "audio/webm";
      const extension = AUDIO_EXTENSIONS[mime] ?? "webm";
      try {
        const file = await toFile(req.body, `question.${extension}`, {
          type: mime,
        });
        const result = await deps.openai.audio.transcriptions.create({
          file,
          model: deps.config.transcribeModel,
        });
        res.json({ text: result.text });
      } catch (err) {
        // Only the message — the spoken words never reach the logs.
        console.error(
          "ask transcription failed:",
          err instanceof Error ? err.message : String(err),
        );
        res.status(502).json({ error: ASK_TRANSCRIBE_FAILED_ERROR });
      }
    },
  );

  return router;
}
