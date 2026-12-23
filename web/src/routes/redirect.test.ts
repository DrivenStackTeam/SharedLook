import { describe, expect, it } from "vitest";

import { resolveRedirect } from "./redirect";

const signedOut = { signedIn: false, mustChangePassword: false };
const signedIn = { signedIn: true, mustChangePassword: false };
const mustChange = { signedIn: true, mustChangePassword: true };

describe("resolveRedirect", () => {
  it("lets a signed-out visitor use the public screens only", () => {
    expect(resolveRedirect(signedOut, "public")).toBeNull();
    expect(resolveRedirect(signedOut, "app")).toBe("/login");
    expect(resolveRedirect(signedOut, "set-password")).toBe("/login");
  });

  it("keeps a signed-in user out of login and signup", () => {
    expect(resolveRedirect(signedIn, "public")).toBe("/home");
    expect(resolveRedirect(signedIn, "app")).toBeNull();
    expect(resolveRedirect(signedIn, "set-password")).toBe("/home");
  });

  it("traps a user who must change their password on /set-password", () => {
    expect(resolveRedirect(mustChange, "set-password")).toBeNull();
    expect(resolveRedirect(mustChange, "public")).toBe("/set-password");
    expect(resolveRedirect(mustChange, "app")).toBe("/set-password");
  });
});
