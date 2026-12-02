import { newTeammateSchema } from "@sharedlook/shared";
import { describe, expect, it } from "vitest";

const valid = {
  organizationId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
  fullName: "Pat Mason",
  email: "pat@example.com",
  role: "crew",
};

describe("newTeammateSchema", () => {
  it.each(["office", "crew"] as const)("accepts the role %s", (role) => {
    expect(newTeammateSchema.safeParse({ ...valid, role }).success).toBe(true);
  });

  it("rejects owner, unknown and missing roles", () => {
    expect(
      newTeammateSchema.safeParse({ ...valid, role: "owner" }).success,
    ).toBe(false);
    expect(newTeammateSchema.safeParse({ ...valid, role: "boss" }).success).toBe(
      false,
    );
    expect(newTeammateSchema.safeParse({ ...valid, role: "" }).success).toBe(
      false,
    );
  });

  it.each(["fullName", "email"] as const)("requires %s", (field) => {
    expect(newTeammateSchema.safeParse({ ...valid, [field]: "" }).success).toBe(
      false,
    );
    expect(
      newTeammateSchema.safeParse({ ...valid, [field]: "   " }).success,
    ).toBe(false);
  });

  it("trims the name and email", () => {
    const result = newTeammateSchema.parse({
      ...valid,
      fullName: "  Pat Mason  ",
      email: "  pat@example.com  ",
    });
    expect(result.fullName).toBe("Pat Mason");
    expect(result.email).toBe("pat@example.com");
  });

  it("rejects a bad email", () => {
    expect(
      newTeammateSchema.safeParse({ ...valid, email: "not-an-email" }).success,
    ).toBe(false);
  });

  it("rejects a malformed organization id", () => {
    expect(
      newTeammateSchema.safeParse({ ...valid, organizationId: "123" }).success,
    ).toBe(false);
  });
});
