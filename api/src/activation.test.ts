import { normalizeActivationCode } from "@sharedlook/shared";
import { expect, test } from "vitest";

// Codes are compared by the SHA-256 of their normalized form, so the one
// thing that matters is that every reasonable way of typing a code lands on
// the same string.
test("dashes, spaces and case don't change a code", () => {
  const canonical = "SLK7Q4MX9TD2KPA";
  expect(normalizeActivationCode("SLK-7Q4M-X9TD-2KPA")).toBe(canonical);
  expect(normalizeActivationCode("slk-7q4m-x9td-2kpa")).toBe(canonical);
  expect(normalizeActivationCode("slk 7q4m x9td 2kpa")).toBe(canonical);
  expect(normalizeActivationCode("  SLK7Q4M X9TD-2KPA  ")).toBe(canonical);
  expect(normalizeActivationCode(canonical)).toBe(canonical);
});

test("inner whitespace of any kind is removed", () => {
  expect(normalizeActivationCode("slk\t7q4m\nx9td 2kpa")).toBe("SLK7Q4MX9TD2KPA");
});

test("different codes stay different", () => {
  expect(normalizeActivationCode("SLK-AAAA-BBBB-CCCC")).not.toBe(
    normalizeActivationCode("SLK-AAAA-BBBB-CCCD"),
  );
});
