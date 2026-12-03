import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";

import { createApp } from "./app";
import type { AdminClient } from "./supabase";

// Same hand-rolled stand-in style as the captures tests: from() dispatches
// on the table name and each table mirrors exactly the chains the handlers
// use. The key test here is the allow-list one — it compares the response's
// keys to a fixed list, so adding any field to the homeowner page fails
// until someone consciously allows it.

const TOKEN = "ab12".repeat(16); // 64 hex chars, like the real column default
const PHOTO_PATH = "org-1/project-1/cap-1/photo-1.jpg";
const RECEIPT_PATH = "org-1/project-1/cap-1/receipt-1.jpg";

interface FakeLink {
  project_id: string;
  organization_id: string;
  revoked_at: string | null;
}

interface FakeUpdate {
  body: string;
  published_at: string;
  photo_paths: string[];
  capture_id: string | null;
}

interface FakeOptions {
  // Omitted or null: no row with that token exists.
  link?: FakeLink | null;
  tasks?: { status: string }[];
  updates?: FakeUpdate[];
  // What capture_media holds with kind = 'photo'.
  photoRows?: { capture_id: string; storage_path: string }[];
  messages?: { body: string; created_at: string }[];
  // How many messages the daily-cap count sees.
  recentCount?: number;
}

function activeLink(): FakeLink {
  return { project_id: "project-1", organization_id: "org-1", revoked_at: null };
}

function makeFakeSupabase(opts: FakeOptions) {
  const messageInserts: Record<string, unknown>[] = [];
  const activityInserts: Record<string, unknown>[] = [];
  const linkLookups: string[] = [];

  const tables: Record<string, unknown> = {
    client_links: {
      select: () => ({
        eq: (_column: string, token: string) => {
          linkLookups.push(token);
          return {
            maybeSingle: () =>
              Promise.resolve({ data: opts.link ?? null, error: null }),
          };
        },
      }),
    },
    projects: {
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({
              data: {
                name: "Garcia Kitchen",
                target_date: "2026-12-19",
                organization_id: "org-1",
              },
              error: null,
            }),
        }),
      }),
    },
    organizations: {
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({ data: { name: "Rivera Plumbing" }, error: null }),
        }),
      }),
    },
    tasks: {
      select: () => ({
        eq: () =>
          Promise.resolve({
            data: opts.tasks ?? [{ status: "done" }, { status: "todo" }],
            error: null,
          }),
      }),
    },
    client_updates: {
      select: () => ({
        eq: () => ({
          order: () => Promise.resolve({ data: opts.updates ?? [], error: null }),
        }),
      }),
    },
    capture_media: {
      select: () => ({
        in: () => ({
          eq: () =>
            Promise.resolve({ data: opts.photoRows ?? [], error: null }),
        }),
      }),
    },
    client_messages: {
      // One select, two chains: .eq().order() lists the messages for the
      // view, .eq().gte() is the daily-cap head count.
      select: () => ({
        eq: () => ({
          order: () =>
            Promise.resolve({ data: opts.messages ?? [], error: null }),
          gte: () =>
            Promise.resolve({
              count: opts.recentCount ?? 0,
              data: null,
              error: null,
            }),
        }),
      }),
      insert: (row: Record<string, unknown>) => {
        messageInserts.push(row);
        return {
          select: () => ({
            single: () =>
              Promise.resolve({
                data: { body: row["body"], created_at: "2026-12-03T12:00:00Z" },
                error: null,
              }),
          }),
        };
      },
    },
    activity: {
      insert: (row: Record<string, unknown>) => {
        activityInserts.push(row);
        return Promise.resolve({ error: null });
      },
    },
  };

  const fake = {
    from: (table: string) => tables[table],
    storage: {
      from: () => ({
        createSignedUrls: (paths: string[]) =>
          Promise.resolve({
            data: paths.map((path) => ({
              path,
              signedUrl: `https://signed.example/${path}`,
            })),
            error: null,
          }),
      }),
    },
  };

  return {
    supabase: fake as unknown as AdminClient,
    messageInserts,
    activityInserts,
    linkLookups,
  };
}

// One server per test. The rate-limit test sends several requests at the
// same app on purpose: the limiter's counters live in it.
function startServer(supabase: AdminClient) {
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase,
  }).listen(0);
  const { port } = server.address() as AddressInfo;
  return { port, close: () => server.close() };
}

async function getView(port: number, token: string) {
  const response = await fetch(`http://127.0.0.1:${port}/public/c/${token}`);
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    json: (await response.json()) as Record<string, unknown>,
  };
}

async function postMessage(port: number, token: string, body: unknown) {
  const response = await fetch(
    `http://127.0.0.1:${port}/public/c/${token}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    json: (await response.json()) as Record<string, unknown>,
  };
}

describe("GET /public/c/:token", () => {
  it("returns 404 for an unknown token, with no-store", async () => {
    const { supabase } = makeFakeSupabase({ link: null });
    const { port, close } = startServer(supabase);
    try {
      const result = await getView(port, TOKEN);
      expect(result.status).toBe(404);
      expect(result.json).toEqual({ error: "We couldn't find that link." });
      expect(result.cacheControl).toBe("no-store");
    } finally {
      close();
    }
  });

  it("answers a revoked token exactly like an unknown one", async () => {
    const revoked = makeFakeSupabase({
      link: { ...activeLink(), revoked_at: "2026-12-01T00:00:00Z" },
    });
    const unknown = makeFakeSupabase({ link: null });
    const serverA = startServer(revoked.supabase);
    const serverB = startServer(unknown.supabase);
    try {
      const resultA = await getView(serverA.port, TOKEN);
      const resultB = await getView(serverB.port, TOKEN);
      expect(resultA.status).toBe(404);
      expect(resultA.json).toEqual(resultB.json);
    } finally {
      serverA.close();
      serverB.close();
    }
  });

  it("rejects a malformed token without touching the table", async () => {
    const { supabase, linkLookups } = makeFakeSupabase({ link: activeLink() });
    const { port, close } = startServer(supabase);
    try {
      const result = await getView(port, "not-a-real-token");
      expect(result.status).toBe(404);
      expect(result.json).toEqual({ error: "We couldn't find that link." });
      expect(linkLookups).toHaveLength(0);
    } finally {
      close();
    }
  });

  it("returns exactly the allowed fields and nothing else", async () => {
    const { supabase } = makeFakeSupabase({
      link: activeLink(),
      tasks: [{ status: "done" }, { status: "done" }, { status: "todo" }],
      updates: [
        {
          body: "Tile is finished.",
          published_at: "2026-12-02T18:00:00Z",
          photo_paths: [PHOTO_PATH],
          capture_id: "cap-1",
        },
      ],
      photoRows: [{ capture_id: "cap-1", storage_path: PHOTO_PATH }],
      messages: [{ body: "Thank you!", created_at: "2026-12-02T19:00:00Z" }],
    });
    const { port, close } = startServer(supabase);
    try {
      const result = await getView(port, TOKEN);
      expect(result.status).toBe(200);
      expect(result.cacheControl).toBe("no-store");

      // The allow-list. If toClientView ever returns a new key — at any
      // level — this fails, and that is the point: no field reaches the
      // homeowner without someone changing this test on purpose.
      expect(Object.keys(result.json).sort()).toEqual([
        "companyName",
        "jobName",
        "messages",
        "progress",
        "targetDate",
        "updates",
      ]);
      const progress = result.json["progress"] as Record<string, unknown>;
      expect(Object.keys(progress).sort()).toEqual(["done", "total"]);
      const updates = result.json["updates"] as Record<string, unknown>[];
      expect(updates).toHaveLength(1);
      expect(Object.keys(updates[0] ?? {}).sort()).toEqual([
        "body",
        "photos",
        "publishedAt",
      ]);
      const messages = result.json["messages"] as Record<string, unknown>[];
      expect(messages).toHaveLength(1);
      expect(Object.keys(messages[0] ?? {}).sort()).toEqual([
        "body",
        "createdAt",
      ]);

      expect(result.json["companyName"]).toBe("Rivera Plumbing");
      expect(result.json["jobName"]).toBe("Garcia Kitchen");
      expect(result.json["targetDate"]).toBe("2026-12-19");
      expect(progress).toEqual({ done: 2, total: 3 });
      expect(updates[0]?.["photos"]).toEqual([
        `https://signed.example/${PHOTO_PATH}`,
      ]);
    } finally {
      close();
    }
  });

  it("signs only photo rows of the update's own capture and drops the rest", async () => {
    const { supabase } = makeFakeSupabase({
      link: activeLink(),
      updates: [
        {
          body: "Done for today.",
          published_at: "2026-12-02T18:00:00Z",
          // The receipt path sneaked into photo_paths somehow; capture_media
          // only knows photo-1 as a photo, so the receipt must vanish.
          photo_paths: [PHOTO_PATH, RECEIPT_PATH],
          capture_id: "cap-1",
        },
        {
          body: "Older update without a capture.",
          published_at: "2026-12-01T18:00:00Z",
          photo_paths: ["org-1/project-1/cap-9/stray.jpg"],
          capture_id: null,
        },
      ],
      photoRows: [{ capture_id: "cap-1", storage_path: PHOTO_PATH }],
    });
    const { port, close } = startServer(supabase);
    try {
      const result = await getView(port, TOKEN);
      expect(result.status).toBe(200);
      const updates = result.json["updates"] as Record<string, unknown>[];
      expect(updates[0]?.["photos"]).toEqual([
        `https://signed.example/${PHOTO_PATH}`,
      ]);
      expect(updates[1]?.["photos"]).toEqual([]);
    } finally {
      close();
    }
  });
});

describe("POST /public/c/:token/messages", () => {
  it("saves the message and writes an activity row without the text", async () => {
    const { supabase, messageInserts, activityInserts } = makeFakeSupabase({
      link: activeLink(),
    });
    const { port, close } = startServer(supabase);
    try {
      const result = await postMessage(port, TOKEN, {
        body: "  Looks great, thank you!  ",
      });
      expect(result.status).toBe(201);
      expect(result.cacheControl).toBe("no-store");
      expect(result.json).toEqual({
        body: "Looks great, thank you!",
        createdAt: "2026-12-03T12:00:00Z",
      });

      expect(messageInserts).toEqual([
        {
          organization_id: "org-1",
          project_id: "project-1",
          body: "Looks great, thank you!",
        },
      ]);
      expect(activityInserts).toEqual([
        {
          organization_id: "org-1",
          project_id: "project-1",
          actor_id: null,
          type: "client_replied",
          summary: "Client replied",
          visibility: "team",
        },
      ]);
    } finally {
      close();
    }
  });

  it("returns 404 for an unknown token without saving anything", async () => {
    const { supabase, messageInserts } = makeFakeSupabase({ link: null });
    const { port, close } = startServer(supabase);
    try {
      const result = await postMessage(port, TOKEN, { body: "Hello" });
      expect(result.status).toBe(404);
      expect(result.json).toEqual({ error: "We couldn't find that link." });
      expect(messageInserts).toHaveLength(0);
    } finally {
      close();
    }
  });

  it("returns 400 for a body over 1,000 characters", async () => {
    const { supabase, messageInserts } = makeFakeSupabase({
      link: activeLink(),
    });
    const { port, close } = startServer(supabase);
    try {
      const result = await postMessage(port, TOKEN, {
        body: "x".repeat(1001),
      });
      expect(result.status).toBe(400);
      expect(result.json).toEqual({
        error: "Keep your message under 1,000 characters.",
      });
      expect(messageInserts).toHaveLength(0);
    } finally {
      close();
    }
  });

  it("returns 429 on the sixth message within a minute", async () => {
    const { supabase, messageInserts } = makeFakeSupabase({
      link: activeLink(),
    });
    const { port, close } = startServer(supabase);
    try {
      for (let i = 0; i < 5; i += 1) {
        const ok = await postMessage(port, TOKEN, { body: `Message ${String(i + 1)}` });
        expect(ok.status).toBe(201);
      }
      const sixth = await postMessage(port, TOKEN, { body: "One too many" });
      expect(sixth.status).toBe(429);
      expect(sixth.cacheControl).toBe("no-store");
      expect(messageInserts).toHaveLength(5);
    } finally {
      close();
    }
  });

  it("returns 429 once the link hits 50 messages in 24 hours", async () => {
    const { supabase, messageInserts } = makeFakeSupabase({
      link: activeLink(),
      recentCount: 50,
    });
    const { port, close } = startServer(supabase);
    try {
      const result = await postMessage(port, TOKEN, { body: "Hello again" });
      expect(result.status).toBe(429);
      expect(result.json).toEqual({
        error: "Too many messages today. Please call or text instead.",
      });
      expect(messageInserts).toHaveLength(0);
    } finally {
      close();
    }
  });
});
