import type { AddressInfo } from "node:net";
import { AuthApiError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { createApp } from "./app";
import type { AdminClient } from "./supabase";

// A hand-rolled stand-in for the few Supabase calls the endpoint makes.
// Writes are recorded so tests can assert what reached "the database".

interface FakeOptions {
  tokenValid?: boolean;
  callerRole?: "owner" | "office" | "crew";
  emailExists?: boolean;
  insertFails?: boolean;
}

interface FakeBuilder {
  select: () => FakeBuilder;
  eq: () => FakeBuilder;
  maybeSingle: () => Promise<{ data: { role: string } | null; error: null }>;
  insert: (
    row: Record<string, unknown>,
  ) => Promise<{ error: { message: string } | null }>;
}

function makeFakeSupabase(opts: FakeOptions) {
  const inserted: Record<string, unknown>[] = [];
  const deleted: string[] = [];
  const createUserCalls: Record<string, unknown>[] = [];

  const builder: FakeBuilder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: () =>
      Promise.resolve({
        data: opts.callerRole === undefined ? null : { role: opts.callerRole },
        error: null,
      }),
    insert: (row) => {
      inserted.push(row);
      return Promise.resolve({
        error: opts.insertFails === true ? { message: "insert failed" } : null,
      });
    },
  };

  const fake = {
    from: () => builder,
    auth: {
      getUser: () =>
        Promise.resolve(
          opts.tokenValid === true
            ? { data: { user: { id: "caller-1" } }, error: null }
            : {
                data: { user: null },
                error: new AuthApiError("invalid JWT", 401, "bad_jwt"),
              },
        ),
      admin: {
        createUser: (attrs: Record<string, unknown>) => {
          createUserCalls.push(attrs);
          return Promise.resolve(
            opts.emailExists === true
              ? {
                  data: { user: null },
                  error: new AuthApiError(
                    "A user with this email address has already been registered",
                    422,
                    "email_exists",
                  ),
                }
              : {
                  data: { user: { id: "new-user-1", email: attrs["email"] } },
                  error: null,
                },
          );
        },
        deleteUser: (id: string) => {
          deleted.push(id);
          return Promise.resolve({ data: { user: null }, error: null });
        },
      },
    },
  };

  return {
    supabase: fake as unknown as AdminClient,
    inserted,
    deleted,
    createUserCalls,
  };
}

const validBody = {
  organizationId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  fullName: "Pat Mason",
  email: "pat@example.com",
  role: "crew",
};

// Starts the real app on a free port, posts once, and returns what came back.
async function postTeammates(
  supabase: AdminClient,
  init: { token?: string; body?: unknown },
) {
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase,
  }).listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (init.token !== undefined) {
      headers["Authorization"] = `Bearer ${init.token}`;
    }
    const response = await fetch(`http://127.0.0.1:${port}/teammates`, {
      method: "POST",
      headers,
      body: JSON.stringify(init.body ?? {}),
    });
    return {
      status: response.status,
      cacheControl: response.headers.get("cache-control"),
      json: (await response.json()) as Record<string, unknown>,
    };
  } finally {
    server.close();
  }
}

describe("POST /teammates", () => {
  it("returns 401 without a token", async () => {
    const { supabase, createUserCalls } = makeFakeSupabase({});
    const result = await postTeammates(supabase, { body: validBody });

    expect(result.status).toBe(401);
    expect(result.json).toEqual({ error: "Sign in to do this." });
    expect(createUserCalls).toHaveLength(0);
  });

  it("returns 401 for a token Supabase rejects", async () => {
    const { supabase } = makeFakeSupabase({ tokenValid: false });
    const result = await postTeammates(supabase, {
      token: "garbage",
      body: validBody,
    });

    expect(result.status).toBe(401);
  });

  it("returns 403 when the caller is crew, not owner", async () => {
    const { supabase, createUserCalls } = makeFakeSupabase({
      tokenValid: true,
      callerRole: "crew",
    });
    const result = await postTeammates(supabase, {
      token: "t",
      body: validBody,
    });

    expect(result.status).toBe(403);
    expect(result.json).toEqual({ error: "Only the owner can add teammates." });
    expect(createUserCalls).toHaveLength(0);
  });

  it("returns 403 when the caller is not a member at all", async () => {
    const { supabase } = makeFakeSupabase({ tokenValid: true });
    const result = await postTeammates(supabase, {
      token: "t",
      body: validBody,
    });

    expect(result.status).toBe(403);
  });

  it("returns 400 for a body that fails the schema", async () => {
    const { supabase, createUserCalls } = makeFakeSupabase({
      tokenValid: true,
      callerRole: "owner",
    });
    const badRole = await postTeammates(supabase, {
      token: "t",
      body: { ...validBody, role: "boss" },
    });
    const noEmail = await postTeammates(supabase, {
      token: "t",
      body: { ...validBody, email: "" },
    });

    expect(badRole.status).toBe(400);
    expect(badRole.json).toEqual({ error: "Pick a role." });
    expect(noEmail.status).toBe(400);
    expect(createUserCalls).toHaveLength(0);
  });

  it("creates the user and membership and returns the password once", async () => {
    const { supabase, inserted, createUserCalls } = makeFakeSupabase({
      tokenValid: true,
      callerRole: "owner",
    });
    const result = await postTeammates(supabase, {
      token: "t",
      body: validBody,
    });

    expect(result.status).toBe(201);
    // The response carries a password; it must never be cached anywhere.
    expect(result.cacheControl).toBe("no-store");
    expect(result.json["email"]).toBe("pat@example.com");
    expect(result.json["temporaryPassword"]).toMatch(
      /^[2-9A-HJ-NP-Za-km-z]{12}$/,
    );

    expect(createUserCalls).toHaveLength(1);
    expect(createUserCalls[0]).toMatchObject({
      email: "pat@example.com",
      email_confirm: true,
      user_metadata: { full_name: "Pat Mason", must_change_password: true },
    });
    expect(createUserCalls[0]["password"]).toBe(
      result.json["temporaryPassword"],
    );

    expect(inserted).toEqual([
      {
        organization_id: validBody.organizationId,
        user_id: "new-user-1",
        role: "crew",
        full_name: "Pat Mason",
        email: "pat@example.com",
      },
    ]);
  });

  it("returns 409 when the email already has an account", async () => {
    const { supabase, inserted, deleted } = makeFakeSupabase({
      tokenValid: true,
      callerRole: "owner",
      emailExists: true,
    });
    const result = await postTeammates(supabase, {
      token: "t",
      body: validBody,
    });

    expect(result.status).toBe(409);
    expect(result.json).toEqual({ error: "This email already has an account" });
    expect(inserted).toHaveLength(0);
    expect(deleted).toHaveLength(0);
  });

  it("deletes the new user when the membership insert fails", async () => {
    const { supabase, deleted } = makeFakeSupabase({
      tokenValid: true,
      callerRole: "owner",
      insertFails: true,
    });
    const result = await postTeammates(supabase, {
      token: "t",
      body: validBody,
    });

    expect(result.status).toBe(500);
    expect(deleted).toEqual(["new-user-1"]);
  });
});
