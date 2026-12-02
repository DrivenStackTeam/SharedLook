import { describe, expect, it } from "vitest";

import { generateTempPassword, TEMP_PASSWORD_LENGTH } from "./temp-password";

describe("generateTempPassword", () => {
  // The character classes spell out the alphabet minus the look-alikes:
  // digits without 0/1, uppercase without I/O, lowercase without l.
  const SHAPE = /^[2-9A-HJ-NP-Za-km-z]{12}$/;

  it("is 12 characters with no look-alike characters", () => {
    expect(TEMP_PASSWORD_LENGTH).toBe(12);
    for (let i = 0; i < 200; i++) {
      expect(generateTempPassword()).toMatch(SHAPE);
    }
  });

  it("differs between calls", () => {
    expect(generateTempPassword()).not.toBe(generateTempPassword());
  });
});
