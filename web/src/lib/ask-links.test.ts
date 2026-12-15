import { describe, expect, it } from "vitest";
import type { AskSource } from "@sharedlook/shared";

import { askSourceHref, askSourceLabel } from "./ask-links";

function source(overrides: Partial<AskSource>): AskSource {
  return {
    kind: "project",
    id: "rec-1",
    project_id: "proj-1",
    label: null,
    date: null,
    ...overrides,
  };
}

describe("askSourceHref", () => {
  it("sends updates to their own page", () => {
    expect(askSourceHref(source({ kind: "update", id: "cap-9" }))).toBe(
      "/projects/proj-1/updates/cap-9",
    );
  });

  it("sends everything else to the project page", () => {
    for (const kind of ["project", "task", "expense", "message"] as const) {
      expect(askSourceHref(source({ kind }))).toBe("/projects/proj-1");
    }
  });
});

describe("askSourceLabel", () => {
  it("uses the answer's own label when present", () => {
    expect(askSourceLabel(source({ label: "Smith House" }))).toBe(
      "Smith House",
    );
  });

  it("falls back to the kind of record", () => {
    expect(askSourceLabel(source({ kind: "expense", label: null }))).toBe(
      "Expense",
    );
    expect(askSourceLabel(source({ kind: "message", label: "  " }))).toBe(
      "Message",
    );
  });
});
