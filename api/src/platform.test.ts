import type { AddressInfo } from "node:net";

import { expect, test } from "vitest";

import { createApp } from "./app";
import type { AdminClient } from "./supabase";

const ADMIN_TOKEN = "admin-token";
const USER_TOKEN = "user-token";
const ADMIN_ID = "1a60b9c2-11f7-4f3d-9a1e-6c2d7b8e9f01";
const USER_ID = "2b71cad3-22e8-4e4e-8b2f-7d3e8c9fa012";
const WS_ID = "3c82dbe4-33f9-4f5f-9c30-8e4f9da0b123";
const NOT_FOUND = { error: "Not found." };

// A chainable stand-in for a PostgREST query: every builder method returns
// the chain again, awaiting it (or maybeSingle/single) yields the preset
// result.
function makeChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  for (const method of ["select", "eq", "ilike", "order", "limit"]) {
    chain[method] = self;
  }
  chain["maybeSingle"] = () => Promise.resolve(result);
  chain["single"] = () => Promise.resolve(result);
  chain["then"] = (
    onFulfilled: (value: unknown) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  return chain;
}

// Admin token → ADMIN_ID (has a platform_admins row); user token → USER_ID
// (no row). Table/rpc results can be overridden per test.
function makeSupabase(overrides: {
  tables?: Record<string, unknown>;
  rpcResult?: unknown;
} = {}) {
  const rpcCalls: Array<Record<string, unknown>> = [];
  const supabase = {
    auth: {
      getUser: (token: string) => {
        if (token === ADMIN_TOKEN) {
          return Promise.resolve({ data: { user: { id: ADMIN_ID } }, error: null });
        }
        if (token === USER_TOKEN) {
          return Promise.resolve({ data: { user: { id: USER_ID } }, error: null });
        }
        return Promise.resolve({
          data: { user: null },
          error: { message: "bad token" },
        });
      },
      admin: {
        getUserById: (id: string) =>
          Promise.resolve({
            data: { user: { id, email: "owner@example.com" } },
            error: null,
          }),
      },
    },
    from: (table: string) => {
      if (table === "platform_admins") {
        // Only the admin has a row; the chain ends in maybeSingle().
        return {
          select: () => ({
            eq: (_column: string, value: string) => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: value === ADMIN_ID ? { user_id: ADMIN_ID } : null,
                  error: null,
                }),
            }),
          }),
        };
      }
      const preset = overrides.tables?.[table] ?? { data: [], error: null };
      return makeChain(preset);
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, ...args });
      return Promise.resolve(
        (overrides.rpcResult as object | undefined) ?? { data: null, error: null },
      );
    },
  } as unknown as AdminClient;
  return { supabase, rpcCalls };
}

async function withApp(
  overrides: Parameters<typeof makeSupabase>[0],
  run: (
    call: (
      method: string,
      path: string,
      token: string | null,
      body?: unknown,
    ) => Promise<globalThis.Response>,
    rpcCalls: Array<Record<string, unknown>>,
  ) => Promise<void>,
) {
  const { supabase, rpcCalls } = makeSupabase(overrides);
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase,
  }).listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const call = (
      method: string,
      path: string,
      token: string | null,
      body?: unknown,
    ) =>
      fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    await run(call, rpcCalls);
  } finally {
    server.close();
  }
}

const ROUTES: Array<[string, string]> = [
  ["GET", "/platform/workspaces"],
  ["GET", `/platform/workspaces/${WS_ID}`],
  ["POST", `/platform/workspaces/${WS_ID}/suspend`],
  ["POST", `/platform/workspaces/${WS_ID}/reactivate`],
  ["GET", "/platform/activation-codes"],
  ["POST", "/platform/activation-codes"],
  ["POST", `/platform/activation-codes/${WS_ID}/revoke`],
  ["GET", "/platform/audit"],
];

test("every platform route answers the same 404 when signed out", async () => {
  await withApp({}, async (call) => {
    for (const [method, path] of ROUTES) {
      const response = await call(method, path, null, method === "POST" ? {} : undefined);
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(await response.json()).toEqual(NOT_FOUND);
    }
  });
});

test("every platform route answers the same 404 for a signed-in non-admin", async () => {
  await withApp({}, async (call, rpcCalls) => {
    for (const [method, path] of ROUTES) {
      const response = await call(method, path, USER_TOKEN, method === "POST" ? {} : undefined);
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(await response.json()).toEqual(NOT_FOUND);
    }
    expect(rpcCalls).toHaveLength(0);
  });
});

test("an admin creating a code gets the readable code back exactly once", async () => {
  const codeId = "4d93ecf5-44fa-4a6a-8d41-9f5aaeb1c234";
  await withApp({ rpcResult: { data: codeId, error: null } }, async (call, rpcCalls) => {
    const response = await call("POST", "/platform/activation-codes", ADMIN_TOKEN, {
      label: "Westbridge pilot",
      maxUses: 2,
      expiresInDays: 30,
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { id: string; code: string; plan: string };
    expect(body.id).toBe(codeId);
    expect(body.code).toMatch(/^SLK-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(body.plan).toBe("pilot");

    // The database saw the hash and the acting admin, never the code itself.
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0]["name"]).toBe("platform_create_activation_code");
    expect(String(rpcCalls[0]["p_code_hash"])).toMatch(/^\\x[0-9a-f]{64}$/);
    expect(rpcCalls[0]["p_actor"]).toBe(ADMIN_ID);
    expect(JSON.stringify(rpcCalls[0])).not.toContain(body.code);
  });
});

test("suspending without a reason is refused; with one it calls the function as the admin", async () => {
  await withApp({}, async (call, rpcCalls) => {
    const refused = await call(
      "POST",
      `/platform/workspaces/${WS_ID}/suspend`,
      ADMIN_TOKEN,
      {},
    );
    expect(refused.status).toBe(400);
    expect(rpcCalls).toHaveLength(0);

    const ok = await call(
      "POST",
      `/platform/workspaces/${WS_ID}/suspend`,
      ADMIN_TOKEN,
      { reason: "unpaid invoice" },
    );
    expect(ok.status).toBe(200);
    expect(rpcCalls).toEqual([
      {
        name: "platform_set_workspace_status",
        p_workspace: WS_ID,
        p_status: "suspended",
        p_reason: "unpaid invoice",
        p_actor: ADMIN_ID,
      },
    ]);
  });
});

test("a database refusal (P0001) reaches the admin as a 400 with its message", async () => {
  await withApp(
    { rpcResult: { data: null, error: { code: "P0001", message: "That code was already revoked." } } },
    async (call) => {
      const response = await call(
        "POST",
        `/platform/activation-codes/${WS_ID}/revoke`,
        ADMIN_TOKEN,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "That code was already revoked.",
      });
    },
  );
});

test("an admin lists workspaces with plan, member count and owner email", async () => {
  await withApp(
    {
      tables: {
        workspaces: {
          data: [
            {
              id: WS_ID,
              name: "Westbridge Foodservice Equipment",
              state: "OH",
              status: "active",
              created_at: "2026-12-01T00:00:00Z",
              workspace_limits: { plan: "pilot" },
              memberships: [
                { user_id: ADMIN_ID, is_owner: true },
                { user_id: USER_ID, is_owner: false },
              ],
            },
          ],
          error: null,
        },
      },
    },
    async (call) => {
      const response = await call("GET", "/platform/workspaces", ADMIN_TOKEN);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([
        {
          id: WS_ID,
          name: "Westbridge Foodservice Equipment",
          state: "OH",
          status: "active",
          plan: "pilot",
          memberCount: 2,
          ownerEmail: "owner@example.com",
          createdAt: "2026-12-01T00:00:00Z",
        },
      ]);
    },
  );
});
