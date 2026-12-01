import { describe, expect, it } from "vitest";

import { resolveRedirect } from "./redirect";

const signedOut = { signedIn: false, hasMembership: false };
const noCompany = { signedIn: true, hasMembership: false };
const member = { signedIn: true, hasMembership: true };

describe("resolveRedirect", () => {
  it("lets a signed-out visitor use the public screens only", () => {
    expect(resolveRedirect(signedOut, "public")).toBeNull();
    expect(resolveRedirect(signedOut, "onboarding")).toBe("/login");
    expect(resolveRedirect(signedOut, "app")).toBe("/login");
  });

  it("always sends a signed-in user without a company to onboarding", () => {
    expect(resolveRedirect(noCompany, "public")).toBe("/onboarding/company");
    expect(resolveRedirect(noCompany, "onboarding")).toBeNull();
    expect(resolveRedirect(noCompany, "app")).toBe("/onboarding/company");
  });

  it("keeps a member out of login, signup and onboarding", () => {
    expect(resolveRedirect(member, "public")).toBe("/jobs");
    // The membership-just-created case: still on /onboarding/company when
    // the membership appears -> straight to /jobs.
    expect(resolveRedirect(member, "onboarding")).toBe("/jobs");
    expect(resolveRedirect(member, "app")).toBeNull();
  });
});
