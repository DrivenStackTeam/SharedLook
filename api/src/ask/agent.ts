// The Ask.ai loop: one question in, a structured answer out, with Claude
// choosing read-only lookups in between. Same house rules as organize.ts —
// messages.create (not parse) so usage is counted even when the final JSON
// fails validation, and zod re-checks what the schema grammar produced.
//
// The model may interleave thinking blocks with its tool calls; the whole
// response.content goes back verbatim each round (append-only), which is
// what keeps those blocks valid on the next request.

import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  askAnswerSchema,
  todayIsoDate,
  type AskAnswer,
  type AskBody,
} from "@sharedlook/shared";

import type { ApiConfig } from "../config";
import type { UserClient } from "../supabase";
import { ASK_SYSTEM_PROMPT } from "./prompt";
import { ASK_TOOLS, collectIds, compactJson, runAskTool } from "./tools";

// How many rounds of lookups one question may spend before the model is
// told to answer with what it has.
export const MAX_TOOL_ROUNDS = 6;

const OUTPUT_FORMAT_SCHEMA = zodOutputFormat(askAnswerSchema).schema;

// Mutated as the loop runs, so the router can log tokens and cost even when
// a later round throws. Never holds question or answer text.
export interface AskUsage {
  inputTokens: number;
  outputTokens: number;
  rounds: number;
}

export interface AskAgentDeps {
  anthropic: Anthropic;
  config: Pick<ApiConfig, "anthropicModel">;
  db: UserClient;
}

export async function askClaude(
  deps: AskAgentDeps,
  body: AskBody,
  usage: AskUsage,
): Promise<AskAnswer> {
  // The API requires the first message to be a user turn; a client that
  // sends history starting mid-conversation gets its leading answers dropped.
  const history = body.history ?? [];
  const firstUser = history.findIndex((turn) => turn.role === "user");
  const messages: Anthropic.MessageParam[] = [
    ...(firstUser === -1 ? [] : history.slice(firstUser)).map(
      (turn): Anthropic.MessageParam => ({
        role: turn.role,
        content: turn.text,
      }),
    ),
    {
      role: "user",
      content: `Today: ${todayIsoDate()}\n\nQuestion: ${body.question}`,
    },
  ];

  // Every id (and photo URL) the lookups actually returned. The final
  // answer may only cite these.
  const allowedIds = new Set<string>();
  let toolRounds = 0;
  let forceAnswer = false;

  for (;;) {
    const response = await deps.anthropic.messages.create({
      model: deps.config.anthropicModel,
      max_tokens: 4096,
      system: ASK_SYSTEM_PROMPT,
      messages,
      // tools stays in every request — a history holding tool_use blocks is
      // rejected without it. "none" is how the last round forces an answer;
      // forcing a specific tool would be rejected by current models.
      tools: ASK_TOOLS,
      tool_choice: forceAnswer ? { type: "none" } : { type: "auto" },
      output_config: {
        format: { type: "json_schema", schema: OUTPUT_FORMAT_SCHEMA },
      },
    });
    usage.rounds += 1;
    usage.inputTokens += response.usage.input_tokens;
    usage.outputTokens += response.usage.output_tokens;

    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }

    const toolUses = response.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
    );
    if (toolUses.length === 0 || response.stop_reason !== "tool_use") {
      const text =
        response.content.find(
          (block): block is Anthropic.TextBlock => block.type === "text",
        )?.text ?? "";
      return finishAnswer(text, allowedIds);
    }

    messages.push({ role: "assistant", content: response.content });

    // All of the round's lookups come back in one user message. A failed
    // lookup becomes an error result, never a thrown request — and never
    // puts row data or database error text in front of the model.
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of toolUses) {
      try {
        const outcome = await runAskTool(deps.db, block.name, block.input);
        if (outcome.ok) {
          collectIds(outcome.payload, allowedIds);
          results.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: compactJson(outcome.payload),
          });
        } else {
          results.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: outcome.message,
            is_error: true,
          });
        }
      } catch (err) {
        console.error(
          "ask lookup failed:",
          err instanceof Error ? err.message : String(err),
        );
        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: "The lookup failed.",
          is_error: true,
        });
      }
    }
    messages.push({ role: "user", content: results });

    toolRounds += 1;
    if (toolRounds >= MAX_TOOL_ROUNDS) forceAnswer = true;
  }
}

function finishAnswer(text: string, allowedIds: Set<string>): AskAnswer {
  let candidate: unknown;
  try {
    candidate = JSON.parse(text);
  } catch {
    throw new Error("the answer was not valid JSON");
  }
  const validated = askAnswerSchema.safeParse(candidate);
  if (!validated.success) {
    throw new Error("the answer did not match the expected shape");
  }
  // The allow-list check: a source or photo the lookups never returned is
  // dropped, so the response can't point at invented or inaccessible rows.
  return {
    ...validated.data,
    sources: validated.data.sources.filter((source) =>
      allowedIds.has(source.id),
    ),
    photos: validated.data.photos.filter((photo) => allowedIds.has(photo.url)),
  };
}
