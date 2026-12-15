import type { AddressInfo } from "node:net";
import type Anthropic from "@anthropic-ai/sdk";
import { AuthApiError } from "@supabase/supabase-js";
import type OpenAI from "openai";
import { describe, expect, it } from "vitest";

import { createApp } from "../app";
import type { AdminClient, UserClient } from "../supabase";
import { askRouter, type AskDeps } from "./router";

// Hand-rolled fakes, like the captures tests. The one that matters most is
// the admin client: its from() throws, so any Ask lookup that reached the
// service-role client would turn the request into a 500 and fail the test.

const PROJECT_ID = "7b1f06c4-52ab-4e58-9d10-3fd04c9a2e71";

const VALID_ANSWER = {
  answer: "The Smith House job is active with a Dec 20 target.",
  sources: [
    {
      kind: "project",
      id: PROJECT_ID,
      project_id: PROJECT_ID,
      label: "Smith House",
      date: null,
    },
  ],
  photos: [],
  needs_project: false,
};

const PROJECT_ROW = {
  id: PROJECT_ID,
  name: "Smith House",
  address: "12 Elm St",
  client_name: "Ann Smith",
  status: "active",
  target_date: "2026-12-20",
  created_at: "2026-12-01T09:00:00+00:00",
};

function makeFakeAdmin(tokenValid: boolean): AdminClient {
  const fake = {
    from: () => {
      throw new Error("admin client used for an Ask lookup");
    },
    auth: {
      getUser: () =>
        Promise.resolve(
          tokenValid
            ? { data: { user: { id: "caller-1" } }, error: null }
            : {
                data: { user: null },
                error: new AuthApiError("invalid JWT", 401, "bad_jwt"),
              },
        ),
    },
  };
  return fake as unknown as AdminClient;
}

interface TableResult {
  data: unknown;
  error: { message: string } | null;
}

// Every filter method returns the chain itself; awaiting it resolves with
// the table's canned rows, and maybeSingle unwraps the first row.
function tableChain(data: unknown): unknown {
  const result: TableResult = { data, error: null };
  const chain: Record<string, unknown> = {
    maybeSingle: () =>
      Promise.resolve({
        data: Array.isArray(data) ? ((data as unknown[])[0] ?? null) : data,
        error: null,
      }),
    then: (
      onFulfilled: (value: TableResult) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => Promise.resolve(result).then(onFulfilled, onRejected),
  };
  for (const method of [
    "select",
    "eq",
    "neq",
    "in",
    "gte",
    "lt",
    "order",
    "limit",
    "ilike",
    "textSearch",
  ]) {
    chain[method] = () => chain;
  }
  return chain;
}

function makeFakeUserDb(tables: Record<string, unknown>) {
  const queriedTables: string[] = [];
  const db = {
    from: (table: string) => {
      queriedTables.push(table);
      return tableChain(tables[table] ?? []);
    },
    storage: {
      from: () => ({
        createSignedUrls: (paths: string[]) =>
          Promise.resolve({
            data: paths.map((path) => ({
              error: null,
              path,
              signedUrl: `https://signed.example/${path}`,
            })),
            error: null,
          }),
      }),
    },
  };
  return { db: db as unknown as UserClient, queriedTables };
}

// One scripted reply per Claude call: tool calls, a final text, or (when the
// script runs out) a rejection.
interface FakeTurn {
  toolUses?: { id: string; name: string; input: unknown }[];
  text?: string;
}

function makeFakeAnthropic(turns: FakeTurn[]) {
  const requests: Record<string, unknown>[] = [];
  let next = 0;
  const client = {
    messages: {
      create: (request: unknown) => {
        requests.push(request as Record<string, unknown>);
        const turn = turns[next];
        next += 1;
        if (turn === undefined) {
          return Promise.reject(new Error("anthropic is down"));
        }
        if (turn.toolUses !== undefined) {
          return Promise.resolve({
            content: turn.toolUses.map((tool) => ({
              type: "tool_use",
              id: tool.id,
              name: tool.name,
              input: tool.input,
            })),
            stop_reason: "tool_use",
            usage: { input_tokens: 1000, output_tokens: 100 },
          });
        }
        return Promise.resolve({
          content: [{ type: "text", text: turn.text ?? "" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1000, output_tokens: 100 },
        });
      },
    },
  };
  return { client: client as unknown as Anthropic, requests };
}

function makeFakeOpenai(opts: { fails?: boolean; text?: string } = {}) {
  const fake = {
    audio: {
      transcriptions: {
        create: () =>
          opts.fails === true
            ? Promise.reject(new Error("openai is down"))
            : Promise.resolve({ text: opts.text ?? "what did we spend" }),
      },
    },
  };
  return fake as unknown as OpenAI;
}

interface DepsOptions {
  tokenValid?: boolean;
  tables?: Record<string, unknown>;
  turns?: FakeTurn[];
  openaiMissing?: boolean;
  openaiFails?: boolean;
}

function makeAskDeps(opts: DepsOptions = {}) {
  const tokens: string[] = [];
  const { db, queriedTables } = makeFakeUserDb(opts.tables ?? {});
  const anthropic = makeFakeAnthropic(opts.turns ?? []);
  const deps: AskDeps = {
    admin: makeFakeAdmin(opts.tokenValid ?? true),
    createUserClient: (accessToken) => {
      tokens.push(accessToken);
      return db;
    },
    anthropic: anthropic.client,
    openai: opts.openaiMissing === true ? null : makeFakeOpenai({ fails: opts.openaiFails }),
    config: {
      anthropicModel: "test-model",
      anthropicInputUsdPerMtok: 2,
      anthropicOutputUsdPerMtok: 10,
      transcribeModel: "test-transcribe",
    },
  };
  return { deps, tokens, queriedTables, anthropicRequests: anthropic.requests };
}

function startServer(ask?: AskDeps) {
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase: makeFakeAdmin(true),
    ask,
  }).listen(0);
  const { port } = server.address() as AddressInfo;
  return { server, port };
}

async function request(
  port: number,
  pathname: string,
  init: { token?: string; body?: unknown; raw?: Buffer; contentType?: string },
) {
  const headers: Record<string, string> = {};
  if (init.token !== undefined) {
    headers["Authorization"] = `Bearer ${init.token}`;
  }
  headers["Content-Type"] =
    init.contentType ?? (init.raw !== undefined ? "audio/webm" : "application/json");
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method: "POST",
    headers,
    body: init.raw ?? JSON.stringify(init.body ?? {}),
  });
  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // The 404 fallback answers with HTML; those tests check only the status.
  }
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    json,
  };
}

async function callOnce(
  ask: AskDeps | undefined,
  pathname: string,
  init: { token?: string; body?: unknown; raw?: Buffer; contentType?: string },
) {
  const { server, port } = startServer(ask);
  try {
    return await request(port, pathname, init);
  } finally {
    server.close();
  }
}

describe("mounting", () => {
  it("the routes don't exist unless ask deps are passed", async () => {
    const noAsk = await callOnce(undefined, "/ask", {
      token: "t",
      body: { question: "hello?" },
    });
    expect(noAsk.status).toBe(404);
    const noTranscribe = await callOnce(undefined, "/ask/transcribe", {
      token: "t",
      raw: Buffer.from("audio"),
    });
    expect(noTranscribe.status).toBe(404);
  });

  it("askRouter itself registers both routes", () => {
    const { deps } = makeAskDeps();
    expect(askRouter(deps)).toBeDefined();
  });
});

describe("POST /ask", () => {
  it("returns 401 without a token", async () => {
    const { deps, anthropicRequests } = makeAskDeps();
    const result = await callOnce(deps, "/ask", { body: { question: "hi" } });
    expect(result.status).toBe(401);
    expect(anthropicRequests).toHaveLength(0);
  });

  it("returns 401 for a rejected token", async () => {
    const { deps } = makeAskDeps({ tokenValid: false });
    const result = await callOnce(deps, "/ask", {
      token: "bad",
      body: { question: "hi" },
    });
    expect(result.status).toBe(401);
  });

  it("returns 400 for an empty question, before Claude is called", async () => {
    const { deps, anthropicRequests } = makeAskDeps();
    const result = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "   " },
    });
    expect(result.status).toBe(400);
    expect(result.json).toEqual({ error: "Type a question first." });
    expect(anthropicRequests).toHaveLength(0);
  });

  it("returns 400 for an over-long question and too much history", async () => {
    const { deps } = makeAskDeps();
    const long = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "x".repeat(1001) },
    });
    expect(long.status).toBe(400);
    const history = Array.from({ length: 7 }, () => ({
      role: "user",
      text: "earlier",
    }));
    const tooMany = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "ok?", history },
    });
    expect(tooMany.status).toBe(400);
  });

  it("answers through the user-scoped client, never the admin client", async () => {
    const { deps, tokens, queriedTables, anthropicRequests } = makeAskDeps({
      tables: { projects: [PROJECT_ROW] },
      turns: [
        { toolUses: [{ id: "tu-1", name: "list_projects", input: {} }] },
        { text: JSON.stringify(VALID_ANSWER) },
      ],
    });
    const result = await callOnce(deps, "/ask", {
      token: "caller-token",
      body: { question: "What's the status of Smith House?" },
    });

    // A lookup on the throwing admin client would have made this a 500.
    expect(result.status).toBe(200);
    expect(result.cacheControl).toBe("no-store");
    expect(result.json["answer"]).toBe(VALID_ANSWER.answer);
    expect(result.json["sources"]).toHaveLength(1);
    // The lookup ran as the caller: the factory got exactly the sent token.
    expect(tokens).toEqual(["caller-token"]);
    expect(queriedTables).toContain("projects");
    expect(anthropicRequests).toHaveLength(2);
    expect(anthropicRequests[1]?.["tool_choice"]).toEqual({ type: "auto" });
  });

  it("drops sources and photos the lookups never returned", async () => {
    const answer = {
      ...VALID_ANSWER,
      sources: [
        ...VALID_ANSWER.sources,
        {
          kind: "expense",
          id: "11111111-1111-1111-1111-111111111111",
          project_id: PROJECT_ID,
          label: "Invented",
          date: null,
        },
      ],
      photos: [
        { url: "https://not-ours.example/x.jpg", project_id: PROJECT_ID, date: null },
      ],
    };
    const { deps } = makeAskDeps({
      tables: { projects: [PROJECT_ROW] },
      turns: [
        { toolUses: [{ id: "tu-1", name: "list_projects", input: {} }] },
        { text: JSON.stringify(answer) },
      ],
    });
    const result = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "status?" },
    });

    expect(result.status).toBe(200);
    const sources = result.json["sources"] as { id: string }[];
    expect(sources).toHaveLength(1);
    expect(sources[0]?.id).toBe(PROJECT_ID);
    expect(result.json["photos"]).toEqual([]);
  });

  it("passes a couldn't-find answer through untouched", async () => {
    const notFound = {
      answer:
        "I couldn't find that — it may be in an update that was never sent.",
      sources: [],
      photos: [],
      needs_project: false,
    };
    const { deps, anthropicRequests } = makeAskDeps({
      turns: [{ text: JSON.stringify(notFound) }],
    });
    const result = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "Where is the unicorn receipt?" },
    });

    expect(result.status).toBe(200);
    expect(result.json["answer"]).toContain("couldn't find");
    expect(result.json["sources"]).toEqual([]);
    expect(anthropicRequests).toHaveLength(1);
  });

  it("forces an answer after six tool rounds", async () => {
    const toolRound = (round: number): FakeTurn => ({
      toolUses: [
        { id: `tu-${String(round)}`, name: "list_projects", input: {} },
      ],
    });
    const { deps, anthropicRequests } = makeAskDeps({
      tables: { projects: [PROJECT_ROW] },
      turns: [
        ...Array.from({ length: 6 }, (_, i) => toolRound(i)),
        { text: JSON.stringify(VALID_ANSWER) },
      ],
    });
    const result = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "keep digging" },
    });

    expect(result.status).toBe(200);
    expect(anthropicRequests).toHaveLength(7);
    // The seventh call may not use tools, but still declares them — the
    // history holds tool blocks, which the API rejects without a tools param.
    expect(anthropicRequests[6]?.["tool_choice"]).toEqual({ type: "none" });
    expect(anthropicRequests[6]?.["tools"]).toBeDefined();
    expect(anthropicRequests[5]?.["tool_choice"]).toEqual({ type: "auto" });
  });

  it("returns 502 with a plain message when Claude fails", async () => {
    const { deps } = makeAskDeps({ turns: [] });
    const result = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "hello?" },
    });
    expect(result.status).toBe(502);
    expect(result.json).toEqual({
      error: "We couldn't answer that — please try again.",
    });
  });

  it("returns 502 when the final reply isn't the expected JSON", async () => {
    const { deps } = makeAskDeps({ turns: [{ text: "not json at all" }] });
    const result = await callOnce(deps, "/ask", {
      token: "t",
      body: { question: "hello?" },
    });
    expect(result.status).toBe(502);
  });

  it("returns 429 past the shared limit, on both routes", async () => {
    // One server on purpose: the limiter's counters live in the app, and the
    // limiter runs before validation, so these cheap 400s count too.
    const { deps } = makeAskDeps();
    const { server, port } = startServer(deps);
    try {
      for (let call = 1; call <= 20; call += 1) {
        const result = await request(port, "/ask", {
          token: "t",
          body: { question: "" },
        });
        expect(result.status).toBe(400);
      }
      const limited = await request(port, "/ask", {
        token: "t",
        body: { question: "" },
      });
      expect(limited.status).toBe(429);
      expect(limited.json).toEqual({
        error: "Too many questions this hour — wait a bit and try again.",
      });
      // The transcribe route shares the same counter.
      const voiceLimited = await request(port, "/ask/transcribe", {
        token: "t",
        raw: Buffer.from("audio-bytes"),
      });
      expect(voiceLimited.status).toBe(429);
    } finally {
      server.close();
    }
  });
});

describe("POST /ask/transcribe", () => {
  it("returns 401 without a token", async () => {
    const { deps } = makeAskDeps();
    const result = await callOnce(deps, "/ask/transcribe", {
      raw: Buffer.from("audio-bytes"),
    });
    expect(result.status).toBe(401);
  });

  it("transcribes a raw audio body and stores nothing", async () => {
    const { deps, queriedTables } = makeAskDeps();
    const result = await callOnce(deps, "/ask/transcribe", {
      token: "t",
      raw: Buffer.from("audio-bytes"),
      contentType: "audio/webm",
    });
    expect(result.status).toBe(200);
    expect(result.cacheControl).toBe("no-store");
    expect(result.json).toEqual({ text: "what did we spend" });
    // No table was touched — nothing saved, nothing read.
    expect(queriedTables).toEqual([]);
  });

  it("returns 400 when the body isn't audio", async () => {
    const { deps } = makeAskDeps();
    const result = await callOnce(deps, "/ask/transcribe", {
      token: "t",
      body: { not: "audio" },
    });
    expect(result.status).toBe(400);
    expect(result.json).toEqual({ error: "Record a question first." });
  });

  it("returns 502 with a plain message when there is no OpenAI key", async () => {
    const { deps } = makeAskDeps({ openaiMissing: true });
    const result = await callOnce(deps, "/ask/transcribe", {
      token: "t",
      raw: Buffer.from("audio-bytes"),
    });
    expect(result.status).toBe(502);
    expect(result.json).toEqual({
      error: "Voice input isn't available — type your question instead.",
    });
  });

  it("returns 502 when transcription fails", async () => {
    const { deps } = makeAskDeps({ openaiFails: true });
    const result = await callOnce(deps, "/ask/transcribe", {
      token: "t",
      raw: Buffer.from("audio-bytes"),
    });
    expect(result.status).toBe(502);
    expect(result.json).toEqual({
      error: "We couldn't hear that — try again, or type your question.",
    });
  });
});
