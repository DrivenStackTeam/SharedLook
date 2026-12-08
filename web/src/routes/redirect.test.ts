import { describe, expect, it } from "vitest";

import { resolveRedirect } from "./redirect";

const signedOut = {
  signedIn: false,
  mustChangePassword: false,
  hasMembership: false,
};
const noCompany = {
  signedIn: true,
  mustChangePassword: false,
  hasMembership: false,
};
const member = {
  signedIn: true,
  mustChangePassword: false,
  hasMembership: true,
};
const mustChange = {
  signedIn: true,
  mustChangePassword: true,
  hasMembership: true,
};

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
    expect(resolveRedirect(member, "public")).toBe("/projects");
    // The membership-just-created case: still on /onboarding/company when
    // the membership appears -> straight to /projects.
    expect(resolveRedirect(member, "onboarding")).toBe("/projects");
    expect(resolveRedirect(member, "app")).toBeNull();
  });

  it("traps a user who must change their password on /set-password", () => {
    expect(resolveRedirect(mustChange, "set-password")).toBeNull();
    expect(resolveRedirect(mustChange, "public")).toBe("/set-password");
    expect(resolveRedirect(mustChange, "onboarding")).toBe("/set-password");
    expect(resolveRedirect(mustChange, "app")).toBe("/set-password");
  });

  it("sends everyone else away from /set-password", () => {
    expect(resolveRedirect(signedOut, "set-password")).toBe("/login");
    expect(resolveRedirect(noCompany, "set-password")).toBe(
      "/onboarding/company",
    );
    expect(resolveRedirect(member, "set-password")).toBe("/projects");
  });
});
