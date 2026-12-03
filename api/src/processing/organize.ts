// Step 5: the one Claude call, plus the validate-and-retry from step 6.
// Structured outputs (output_config.format, type json_schema) constrain what
// Claude can produce, and the same zod schema still validates the response
// in code — the output is never trusted on its own.
//
// messages.create is used rather than the parse() helper so that a reply
// failing validation still yields its usage: every attempt, good or bad,
// gets an ai_runs row with tokens and cost.

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  organizeResultSchema,
  type Json,
  type OrganizeResult,
} from "@sharedlook/shared";

import type { AiRunRecord, ProcessingConfig, ProcessingDeps } from "./deps";
import type { JobContext } from "./context";
import type { LoadedImage } from "./images";
import { PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";

export interface OrganizeInput {
  captureId: string;
  organizationId: string;
  transcript: string | null;
  note: string | null;
  images: LoadedImage[];
  context: JobContext;
}

export function anthropicCostUsd(
  inputTokens: number,
  outputTokens: number,
  config: Pick<
    ProcessingConfig,
    "anthropicInputUsdPerMtok" | "anthropicOutputUsdPerMtok"
  >,
): number {
  return (
    (inputTokens / 1_000_000) * config.anthropicInputUsdPerMtok +
    (outputTokens / 1_000_000) * config.anthropicOutputUsdPerMtok
  );
}

// ---------------------------------------------------------------------------
// The JSON schema sent to the API, built from the shared zod schema by the
// SDK's own transform, which rewrites what the structured-output endpoint
// can't take: a discriminated union's oneOf becomes anyOf, and unsupported
// keywords (pattern, minimum, ...) move into the description as prose. zod
// still enforces the real constraints in code, below.

const OUTPUT_FORMAT_SCHEMA = zodOutputFormat(organizeResultSchema).schema;

function callClaude(
  deps: Pick<ProcessingDeps, "anthropic" | "config">,
  content: Anthropic.ContentBlockParam[],
): Promise<Anthropic.Message> {
  return deps.anthropic.messages.create({
    model: deps.config.anthropicModel,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content }],
    output_config: {
      format: { type: "json_schema", schema: OUTPUT_FORMAT_SCHEMA },
    },
  });
}

// ---------------------------------------------------------------------------
// Building the user message: context first, then the words, then the images
// — photos and the receipt labelled apart, so expenses come from the receipt.

function contextBlock(context: JobContext): string {
  const tasks =
    context.openTasks.length === 0
      ? "- none"
      : context.openTasks
          .map(
            (task) =>
              `- id ${task.id} | ${task.status} | ${task.title}` +
              (task.due_date === null ? "" : ` (due ${task.due_date})`),
          )
          .join("\n");
  return [
    `Job: ${context.jobName}`,
    `Target date: ${context.targetDate ?? "none"}`,
    `Audience: ${context.audience}`,
    `Today: ${context.today}`,
    "Open tasks:",
    tasks,
  ].join("\n");
}

const IMAGE_MEDIA_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function imageBlock(image: LoadedImage): Anthropic.ImageBlockParam {
  const mediaType = IMAGE_MEDIA_TYPES.has(image.mediaType)
    ? image.mediaType
    : "image/jpeg";
  return {
    type: "image",
    source: {
      type: "base64",
      media_type: mediaType as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
      data: image.base64,
    },
  };
}

function buildContent(input: OrganizeInput): Anthropic.ContentBlockParam[] {
  const blocks: Anthropic.ContentBlockParam[] = [
    { type: "text", text: contextBlock(input.context) },
  ];
  if (input.transcript !== null && input.transcript.trim() !== "") {
    blocks.push({
      type: "text",
      text: `Voice note transcript:\n${input.transcript}`,
    });
  }
  if (input.note !== null && input.note.trim() !== "") {
    blocks.push({ type: "text", text: `Typed note:\n${input.note}` });
  }
  const photos = input.images.filter((image) => image.kind === "photo");
  if (photos.length > 0) {
    blocks.push({ type: "text", text: "Photos from the job:" });
    for (const photo of photos) blocks.push(imageBlock(photo));
  }
  const receipt = input.images.find((image) => image.kind === "receipt");
  if (receipt !== undefined) {
    blocks.push({ type: "text", text: "The receipt:" });
    blocks.push(imageBlock(receipt));
  }
  return blocks;
}

// ---------------------------------------------------------------------------

export async function organize(
  deps: Pick<ProcessingDeps, "anthropic" | "config" | "recordAiRun">,
  input: OrganizeInput,
): Promise<OrganizeResult> {
  const content = buildContent(input);
  let lastProblem = "";

  // One retry on invalid output, then fail. Transient API errors are already
  // retried inside the SDK; a thrown error here is final for this attempt.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const run: AiRunRecord = {
      organizationId: input.organizationId,
      captureId: input.captureId,
      kind: "organize",
      model: deps.config.anthropicModel,
      promptVersion: PROMPT_VERSION,
      inputTokens: null,
      outputTokens: null,
      audioSeconds: null,
      costUsd: null,
      durationMs: 0,
      rawOutput: null,
      error: null,
    };
    const started = Date.now();

    let response: Anthropic.Message;
    try {
      response = await callClaude(deps, content);
    } catch (err) {
      run.durationMs = Date.now() - started;
      run.error = err instanceof Error ? err.message : String(err);
      await deps.recordAiRun(run);
      throw err;
    }

    run.durationMs = Date.now() - started;
    run.inputTokens = response.usage.input_tokens;
    run.outputTokens = response.usage.output_tokens;
    run.costUsd = anthropicCostUsd(
      response.usage.input_tokens,
      response.usage.output_tokens,
      deps.config,
    );

    const text =
      response.content.find((block) => block.type === "text")?.text ?? "";
    let problem: string;
    try {
      const candidate: unknown = JSON.parse(text);
      run.rawOutput = candidate as Json;
      const validated = organizeResultSchema.safeParse(candidate);
      if (validated.success) {
        await deps.recordAiRun(run);
        return validated.data;
      }
      problem = "the reply did not match the expected shape";
    } catch {
      problem = "the reply was not valid JSON";
    }

    run.error = problem;
    await deps.recordAiRun(run);
    lastProblem = problem;
  }

  throw new Error(`Claude's output failed validation twice: ${lastProblem}`);
}
