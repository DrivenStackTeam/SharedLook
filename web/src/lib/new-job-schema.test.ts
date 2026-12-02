import {
  jobTaskSchema,
  newJobSchema,
  normalizeUsPhone,
  todayIsoDate,
} from "@sharedlook/shared";
import { describe, expect, it } from "vitest";

// A local calendar date some days from now, as YYYY-MM-DD.
function localIsoDate(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(date.getFullYear())}-${month}-${day}`;
}

const valid = {
  name: "Kitchen remodel",
  address: "12 Oak St",
  targetDate: localIsoDate(7),
  clientName: "Dana Smith",
  clientPhone: "(555) 123-4567",
  clientEmail: "dana@example.com",
  tasks: ["Demo the old cabinets", "Order countertop"],
};

describe("newJobSchema", () => {
  it("accepts a complete job", () => {
    expect(newJobSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts a job without address, email or tasks", () => {
    const result = newJobSchema.safeParse({
      ...valid,
      address: "",
      clientEmail: "",
      tasks: [],
    });
    expect(result.success).toBe(true);
  });

  it.each(["name", "clientName", "clientPhone"] as const)(
    "requires %s",
    (field) => {
      expect(newJobSchema.safeParse({ ...valid, [field]: "" }).success).toBe(
        false,
      );
      expect(newJobSchema.safeParse({ ...valid, [field]: "   " }).success).toBe(
        false,
      );
    },
  );

  it("trims text fields", () => {
    const result = newJobSchema.parse({
      ...valid,
      name: "  Kitchen remodel  ",
      tasks: ["  Demo  "],
    });
    expect(result.name).toBe("Kitchen remodel");
    expect(result.tasks).toEqual(["Demo"]);
  });

  it.each([
    "555-123-4567",
    "(555) 123-4567",
    "555.123.4567",
    "5551234567",
    "+1 555 123 4567",
  ])("accepts the phone format %s", (clientPhone) => {
    expect(newJobSchema.safeParse({ ...valid, clientPhone }).success).toBe(
      true,
    );
  });

  it.each(["123", "555-123-456", "call me", "55512345678"])(
    "rejects the phone %s",
    (clientPhone) => {
      expect(newJobSchema.safeParse({ ...valid, clientPhone }).success).toBe(
        false,
      );
    },
  );

  it("rejects a bad email but allows an empty one", () => {
    expect(
      newJobSchema.safeParse({ ...valid, clientEmail: "not-an-email" })
        .success,
    ).toBe(false);
    expect(
      newJobSchema.safeParse({ ...valid, clientEmail: "" }).success,
    ).toBe(true);
  });

  it("accepts today and tomorrow as target dates", () => {
    expect(
      newJobSchema.safeParse({ ...valid, targetDate: localIsoDate(0) })
        .success,
    ).toBe(true);
    expect(
      newJobSchema.safeParse({ ...valid, targetDate: localIsoDate(1) })
        .success,
    ).toBe(true);
  });

  it("rejects yesterday and non-dates", () => {
    expect(
      newJobSchema.safeParse({ ...valid, targetDate: localIsoDate(-1) })
        .success,
    ).toBe(false);
    expect(
      newJobSchema.safeParse({ ...valid, targetDate: "soon" }).success,
    ).toBe(false);
    expect(newJobSchema.safeParse({ ...valid, targetDate: "" }).success).toBe(
      false,
    );
  });

  it("limits tasks to 30 lines of 1-120 characters", () => {
    expect(
      newJobSchema.safeParse({ ...valid, tasks: Array<string>(31).fill("Task") })
        .success,
    ).toBe(false);
    expect(
      newJobSchema.safeParse({ ...valid, tasks: ["", "Fine"] }).success,
    ).toBe(false);
    expect(
      newJobSchema.safeParse({ ...valid, tasks: ["x".repeat(121)] }).success,
    ).toBe(false);
    expect(
      newJobSchema.safeParse({ ...valid, tasks: ["x".repeat(120)] }).success,
    ).toBe(true);
  });
});

describe("jobTaskSchema", () => {
  it("rejects blank lines and trims", () => {
    expect(jobTaskSchema.safeParse("   ").success).toBe(false);
    expect(jobTaskSchema.parse("  Hang drywall  ")).toBe("Hang drywall");
  });
});

describe("normalizeUsPhone", () => {
  it.each([
    "555-123-4567",
    "(555) 123-4567",
    "555.123.4567",
    "5551234567",
    "+1 555 123 4567",
    "1-555-123-4567",
  ])("turns %s into +15551234567", (input) => {
    expect(normalizeUsPhone(input)).toBe("+15551234567");
  });
});

describe("todayIsoDate", () => {
  it("returns a YYYY-MM-DD string for the local day", () => {
    expect(todayIsoDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayIsoDate()).toBe(localIsoDate(0));
  });
});
