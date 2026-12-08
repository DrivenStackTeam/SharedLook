import { newJobSchema } from "@sharedlook/shared";
import { describe, expect, it } from "vitest";

import { fieldErrorsOf } from "./form-errors";

describe("fieldErrorsOf", () => {
  it("keys messages by the issue path, including array items", () => {
    const result = newJobSchema.safeParse({
      name: "",
      address: "",
      targetDate: "2099-01-01",
      clientName: "Dana",
      clientPhone: "(555) 123-4567",
      clientEmail: "",
      tasks: ["Fine", "Also fine", ""],
    });
    expect(result.success).toBe(false);
    if (result.success) return;

    const errors = fieldErrorsOf(result.error);
    expect(errors["name"]).toBe("Project name is required.");
    expect(errors["tasks.2"]).toBe("Type a task or remove this line.");
    expect(errors["tasks.0"]).toBeUndefined();
  });

  it("keeps the first message when a field fails twice", () => {
    const errors = fieldErrorsOf({
      issues: [
        { path: ["clientPhone"], message: "first" },
        { path: ["clientPhone"], message: "second" },
      ],
    });
    expect(errors["clientPhone"]).toBe("first");
  });
});
