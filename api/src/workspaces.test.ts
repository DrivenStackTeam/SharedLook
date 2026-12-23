import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";

import { normalizeActivationCode } from "@sharedlook/shared";
import { expect, test } from "vitest";

import { createApp } from "./app";
import type { AdminClient } from "./supabase";

const USER_ID = "7f9c0d7e-5a31-4a2e-9b6f-2b1d3c4e5f60";
const WORKSPACE_ID = "0b54a9c2-88f7-4f3d-9a1e-6c2d7b8e9f01";
const TOKEN = "test-access-token";
const INVALID_BODY = { error: "That code isn't valid." };

// A stand-in admin client: requireAuth accepts TOKEN, and every
// redeem_activation_code call is recorded and answers with `result`.
function makeSupabase(result: string) {
  const rpcCalls: Array<Record<string, unknown>> = [];
  const supabase = {
    auth: {
      getUser: (token: string) =>
        Promise.resolve(
          token === TOKEN
            ? { data: { user: { id: USER_ID } }, error: null }
            : { data: { user: null }, error: { message: "bad token" } },
        ),
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, ...args });
      return Promise.resolve({ data: result, error: null });
    },
  } as unknown as AdminClient;
  return { supabase, rpcCalls };
}

// Each scenario gets its own app so the in-memory rate limiters start fresh.
async function withApp(
  result: string,
  run: (
    activate: (init?: {
      token?: string | null;
      body?: unknown;
      workspaceId?: string;
    }) => Promise<Response>,
    rpcCalls: Array<Record<string, unknown>>,
  ) => Promise<void>,
) {
  const { supabase, rpcCalls } = makeSupabase(result);
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase,
  }).listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const activate = ({
      token = TOKEN,
      body = { code: "SLK-7Q4M-X9TD-2KPA" },
      workspaceId = WORKSPACE_ID,
    }: {
      token?: string | null;
      body?: unknown;
      workspaceId?: string;
    } = {}) =>
      fetch(`http://127.0.0.1:${port}/workspaces/${workspaceId}/activate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
      });
    await run(activate, rpcCalls);
  } finally {
    server.close();
  }
}

test("401 without a token", async () => {
  await withApp("ok", async (activate, rpcCalls) => {
    const response = await activate({ token: null });
    expect(response.status).toBe(401);
    expect(rpcCalls).toHaveLength(0);
  });
});

test("a valid code activates: hash of the normalized code reaches the database", async () => {
  await withApp("ok", async (activate, rpcCalls) => {
    // Lower case with stray spaces — the api must normalize before hashing.
    const response = await activate({ body: { code: " slk-7q4m x9td-2kpa " } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    const expectedHash = createHash("sha256")
      .update(normalizeActivationCode(" slk-7q4m x9td-2kpa "))
      .digest("hex");
    expect(rpcCalls).toEqual([
      {
        name: "redeem_activation_code",
        p_workspace: WORKSPACE_ID,
        p_code_hash: `\\x${expectedHash}`,
        p_user: USER_ID,
      },
    ]);
  });
});

// The database answers 'invalid' for a reused, expired, revoked or unknown
// code, and when the caller isn't an administrator of the workspace. The api
// must pass every one of them through as the same 400.
test("every 'invalid' from the database becomes the same 400", async () => {
  await withApp("invalid", async (activate) => {
    const response = await activate();
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(INVALID_BODY);
  });
});

test("a malformed body is refused with the same 400, without touching the database", async () => {
  await withApp("ok", async (activate, rpcCalls) => {
    for (const body of [{}, { code: "" }, { code: "   - -  " }]) {
      const response = await activate({ body });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(INVALID_BODY);
    }
    expect(rpcCalls).toHaveLength(0);
  });
});

test("a workspace id that isn't a uuid gets the same 400, without touching the database", async () => {
  await withApp("ok", async (activate, rpcCalls) => {
    const response = await activate({ workspaceId: "not-a-uuid" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(INVALID_BODY);
    expect(rpcCalls).toHaveLength(0);
  });
});

test("the sixth attempt inside a minute is rate limited", async () => {
  await withApp("invalid", async (activate) => {
    for (let i = 0; i < 5; i++) {
      const response = await activate();
      expect(response.status).toBe(400);
    }
    const sixth = await activate();
    expect(sixth.status).toBe(429);
  });
});
