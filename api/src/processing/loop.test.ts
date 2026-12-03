import { describe, expect, it } from "vitest";

import { claimableOrFilter, sweepAbandonedDrafts } from "./loop";
import type { AdminClient } from "../supabase";

describe("claimableOrFilter", () => {
  it("matches the three branches of claim_capture's WHERE", () => {
    const filter = claimableOrFilter(new Date("2026-12-02T12:00:00.000Z"));

    expect(filter).toBe(
      [
        "status.eq.pending",
        "and(status.eq.failed,attempts.lt.3,processing_started_at.lt.2026-12-02T11:58:00.000Z)",
        "and(status.eq.processing,attempts.lt.5,processing_started_at.lt.2026-12-02T11:55:00.000Z)",
      ].join(","),
    );
  });
});

describe("sweepAbandonedDrafts", () => {
  it("removes a stale draft's files first, then the row", () => {
    const events: string[] = [];
    const staleDraft = {
      id: "cap-1",
      organization_id: "org-1",
      project_id: "project-1",
    };

    const fake = {
      from: () => ({
        select: () => ({
          eq: () => ({
            lt: () => ({
              limit: () => Promise.resolve({ data: [staleDraft], error: null }),
            }),
          }),
        }),
        delete: () => ({
          eq: () => ({
            eq: () => {
              events.push("delete row");
              return Promise.resolve({ error: null });
            },
          }),
        }),
      }),
      storage: {
        from: () => ({
          list: (folder: string) => {
            events.push(`list ${folder}`);
            return Promise.resolve({
              data: [{ name: "voice.m4a" }, { name: "site.jpg" }],
              error: null,
            });
          },
          remove: (paths: string[]) => {
            events.push(`remove ${paths.join(" ")}`);
            return Promise.resolve({ error: null });
          },
        }),
      },
    };

    return sweepAbandonedDrafts({
      supabase: fake as unknown as AdminClient,
    }).then(() => {
      expect(events).toEqual([
        "list org-1/project-1/cap-1",
        "remove org-1/project-1/cap-1/voice.m4a org-1/project-1/cap-1/site.jpg",
        "delete row",
      ]);
    });
  });

  it("does nothing when no draft is old enough", async () => {
    const fake = {
      from: () => ({
        select: () => ({
          eq: () => ({
            lt: () => ({
              limit: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        }),
        delete: () => {
          throw new Error("nothing should be deleted");
        },
      }),
      storage: {
        from: () => ({
          list: () => {
            throw new Error("nothing should be listed");
          },
        }),
      },
    };

    await expect(
      sweepAbandonedDrafts({ supabase: fake as unknown as AdminClient }),
    ).resolves.toBeUndefined();
  });
});
