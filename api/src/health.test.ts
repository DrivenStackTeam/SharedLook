import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { createApp } from "./app";
import type { AdminClient } from "./supabase";

test("GET /health returns { ok: true }", async () => {
  // /health never touches Supabase, so an empty stand-in is enough.
  const server = createApp({
    webOrigin: "http://localhost:5173",
    supabase: {} as unknown as AdminClient,
  }).listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  } finally {
    server.close();
  }
});
