import type { OrganizeResult } from "@sharedlook/shared";
import { describe, expect, it } from "vitest";

import {
  applyChecks,
  dropClientUpdateForInternal,
  dropUnknownTaskIds,
  moneyFlags,
  tierForType,
} from "./checks";

const TASK_ID = "11111111-1111-4111-8111-111111111111";
const UNKNOWN_ID = "22222222-2222-4222-8222-222222222222";

function result(overrides: Partial<OrganizeResult> = {}): OrganizeResult {
  return {
    summary: "Tile finished; plumbing can start Friday.",
    changes: [],
    attention: null,
    client_update: null,
    ...overrides,
  };
}

describe("tierForType", () => {
  it("maps every change type to its tier", () => {
    expect(tierForType("task_status")).toBe(2);
    expect(tierForType("new_task")).toBe(2);
    expect(tierForType("due_date_change")).toBe(2);
    expect(tierForType("target_date_change")).toBe(2);
    expect(tierForType("client_update")).toBe(3);
    expect(tierForType("expense")).toBe(4);
  });
});

describe("dropUnknownTaskIds", () => {
  it("drops task changes whose id is not on the job", () => {
    const cleaned = dropUnknownTaskIds(
      result({
        changes: [
          {
            type: "task_status",
            task_id: TASK_ID,
            new_status: "done",
            reason: "'finished the tile'",
          },
          {
            type: "task_status",
            task_id: UNKNOWN_ID,
            new_status: "done",
            reason: "'also done'",
          },
          {
            type: "due_date_change",
            task_id: UNKNOWN_ID,
            new_due_date: "2026-12-10",
            reason: "'moved to next week'",
          },
          {
            type: "new_task",
            title: "Start plumbing",
            due_date: null,
            reason: "'plumbing can start'",
          },
        ],
      }),
      new Set([TASK_ID]),
    );

    expect(cleaned.changes).toHaveLength(2);
    expect(cleaned.changes[0]).toMatchObject({
      type: "task_status",
      task_id: TASK_ID,
    });
    // Changes that don't point at a task pass through untouched.
    expect(cleaned.changes[1]).toMatchObject({ type: "new_task" });
  });
});

describe("dropClientUpdateForInternal", () => {
  it("drops the client update on an internal capture", () => {
    const cleaned = dropClientUpdateForInternal(
      result({ client_update: "The tile is finished." }),
      "internal",
    );
    expect(cleaned.client_update).toBeNull();
  });

  it("keeps the client update on a client capture", () => {
    const cleaned = dropClientUpdateForInternal(
      result({ client_update: "The tile is finished." }),
      "client",
    );
    expect(cleaned.client_update).toBe("The tile is finished.");
  });
});

describe("moneyFlags", () => {
  it("flags currency amounts in homeowner text", () => {
    expect(moneyFlags("The tile cost $450 extra.")).toEqual(["contains_money"]);
    expect(moneyFlags("That ran to £1,200.50 in parts.")).toEqual([
      "contains_money",
    ]);
    expect(moneyFlags("We spent 450 dollars on fixtures.")).toEqual([
      "contains_money",
    ]);
  });

  it("leaves money-free text unflagged", () => {
    expect(moneyFlags("The bathroom tile is finished.")).toEqual([]);
    expect(moneyFlags("Plumbing starts Friday at 9.")).toEqual([]);
    expect(moneyFlags(null)).toEqual([]);
  });
});

describe("applyChecks", () => {
  it("builds rows with tiers, targets and after values per type", () => {
    const checked = applyChecks(
      result({
        changes: [
          {
            type: "task_status",
            task_id: TASK_ID,
            new_status: "done",
            reason: "'finished the tile'",
          },
          {
            type: "target_date_change",
            new_target_date: "2027-01-15",
            reason: "'two more weeks'",
          },
          {
            type: "expense",
            supplier: "Home Depot",
            amount_cents: 42800,
            currency: "USD",
            spent_on: "2026-12-01",
            reason: "Home Depot receipt",
          },
        ],
        client_update: "Tile is done. Total was $450.",
      }),
      { taskIds: new Set([TASK_ID]), audience: "client" },
    );

    expect(checked.changes).toEqual([
      {
        tier: 2,
        type: "task_status",
        targetId: TASK_ID,
        after: { status: "done" },
        reason: "'finished the tile'",
        flags: [],
      },
      {
        tier: 2,
        type: "target_date_change",
        targetId: null,
        after: { target_date: "2027-01-15" },
        reason: "'two more weeks'",
        flags: [],
      },
      {
        tier: 4,
        type: "expense",
        targetId: null,
        after: {
          supplier: "Home Depot",
          amount_cents: 42800,
          currency: "USD",
          spent_on: "2026-12-01",
        },
        reason: "Home Depot receipt",
        flags: [],
      },
    ]);
    expect(checked.clientUpdate).toEqual({
      text: "Tile is done. Total was $450.",
      flags: ["contains_money"],
    });
  });

  it("applies the internal-audience drop before building rows", () => {
    const checked = applyChecks(
      result({ client_update: "The tile is finished." }),
      { taskIds: new Set(), audience: "internal" },
    );
    expect(checked.clientUpdate).toBeNull();
  });

  it("carries the attention sentence through, and null when there is none", () => {
    const heads = applyChecks(
      result({
        attention: "Tile cost more than estimated and the project is behind.",
      }),
      { taskIds: new Set(), audience: "internal" },
    );
    expect(heads.attention).toBe(
      "Tile cost more than estimated and the project is behind.",
    );
    // It is a capture field, never a proposed change.
    expect(heads.changes).toEqual([]);

    const quiet = applyChecks(result(), { taskIds: new Set(), audience: "client" });
    expect(quiet.attention).toBeNull();
  });
});
