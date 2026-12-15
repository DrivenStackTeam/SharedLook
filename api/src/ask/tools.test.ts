import { describe, expect, it } from "vitest";

import { collectIds, compactJson, escapeLike, findExcerpt } from "./tools";

describe("escapeLike", () => {
  it("escapes the ilike wildcards and the escape character itself", () => {
    expect(escapeLike("50% off_deal\\now")).toBe("50\\% off\\_deal\\\\now");
  });

  it("leaves plain words alone", () => {
    expect(escapeLike("exterior paint")).toBe("exterior paint");
  });
});

describe("compactJson", () => {
  it("returns small payloads unchanged", () => {
    expect(compactJson({ a: 1 })).toBe('{"a":1}');
  });

  it("halves arrays until the payload fits", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      id: `row-${String(i)}`,
      text: "x".repeat(400),
    }));
    const text = compactJson({ rows }, 4000);
    expect(text.length).toBeLessThanOrEqual(4000);
    const parsed = JSON.parse(text) as { rows: unknown[] };
    expect(parsed.rows.length).toBeGreaterThan(0);
    expect(parsed.rows.length).toBeLessThan(20);
    // The newest rows (the front of the array) survive.
    expect((parsed.rows[0] as { id: string }).id).toBe("row-0");
  });

  it("is deterministic", () => {
    const rows = Array.from({ length: 16 }, (_, i) => ({
      id: i,
      text: "y".repeat(500),
    }));
    expect(compactJson({ rows }, 3000)).toBe(compactJson({ rows }, 3000));
  });
});

describe("collectIds", () => {
  it("harvests ids and urls from nested payloads", () => {
    const into = new Set<string>();
    collectIds(
      {
        projects: [{ id: "p-1", name: "Smith House" }],
        photos: [{ url: "https://signed/a.jpg", capture_id: "c-1" }],
        project: { id: "p-2", project_id: "p-2" },
      },
      into,
    );
    expect(into).toEqual(
      new Set(["p-1", "https://signed/a.jpg", "c-1", "p-2"]),
    );
  });

  it("ignores non-string values and other keys", () => {
    const into = new Set<string>();
    collectIds({ id: 7, name: "not-an-id", total_cents: 100 }, into);
    expect(into.size).toBe(0);
  });
});

describe("findExcerpt", () => {
  it("returns a window around the first query word", () => {
    const transcript = `${"a".repeat(500)} we used Sherwin exterior satin ${"b".repeat(500)}`;
    const excerpt = findExcerpt([null, transcript], "sherwin paint");
    expect(excerpt).toContain("Sherwin");
    expect(excerpt.length).toBeLessThanOrEqual(300);
  });

  it("falls back to the start of the first non-empty text", () => {
    const excerpt = findExcerpt(["typed note here", null], "zzz");
    expect(excerpt).toBe("typed note here");
  });

  it("returns empty when there is no text at all", () => {
    expect(findExcerpt([null, null], "paint")).toBe("");
  });
});
