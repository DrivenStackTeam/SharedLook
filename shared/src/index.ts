import { z } from "zod";

// Example schema. Real schemas (captures, proposed changes, ...) arrive with
// their features. The api bundles this package, and the web imports it as
// TypeScript source, so anything exported here is usable in both.
export const healthResponseSchema = z.object({
  ok: z.literal(true),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

// Generated from the live schema by `npm run db:types` at the repo root.
export type * from "./database.types";
