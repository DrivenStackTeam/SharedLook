import { describe, expect, it } from "vitest";

import { formatDate, formatDateTime, formatPhone, telHref } from "./format";

describe("formatDate", () => {
  it("shows the calendar day it was given, regardless of timezone", () => {
    // new Date("2026-12-14") would be UTC midnight, i.e. Dec 13 in the US.
    expect(formatDate("2026-12-14")).toBe("Dec 14, 2026");
  });

  it("returns anything that isn't YYYY-MM-DD unchanged", () => {
    expect(formatDate("soon")).toBe("soon");
  });
});

describe("formatDateTime", () => {
  it("shows month, day and clock time", () => {
    // The exact time depends on the machine's timezone, so assert the shape.
    expect(formatDateTime("2026-12-02T18:30:00+00:00")).toMatch(
      /^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} (AM|PM)$/,
    );
  });

  it("returns anything unparsable unchanged", () => {
    expect(formatDateTime("just now")).toBe("just now");
  });
});

describe("formatPhone", () => {
  it("formats a stored E.164 number for display", () => {
    expect(formatPhone("+15551234567")).toBe("(555) 123-4567");
  });

  it("leaves anything else as stored", () => {
    expect(formatPhone("555-123-4567")).toBe("555-123-4567");
  });
});

describe("telHref", () => {
  it("links the stored E.164 value", () => {
    expect(telHref("+15551234567")).toBe("tel:+15551234567");
  });

  it("strips formatting from legacy values", () => {
    expect(telHref("(555) 123-4567")).toBe("tel:5551234567");
  });
});
