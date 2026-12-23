import { describe, expect, it } from "vitest";

import { friendlyAuthError, friendlyRpcError } from "./auth-errors";

describe("friendlyAuthError", () => {
  it("maps a wrong password", () => {
    expect(friendlyAuthError({ code: "invalid_credentials", status: 400 })).toBe(
      "That email and password don’t match. Try again or reset your password.",
    );
  });

  it("maps an email that already has an account", () => {
    expect(friendlyAuthError({ code: "user_already_exists" })).toBe(
      "That email already has an account — sign in instead.",
    );
    expect(friendlyAuthError({ code: "email_exists" })).toBe(
      "That email already has an account — sign in instead.",
    );
  });

  it("maps a weak password", () => {
    expect(friendlyAuthError({ code: "weak_password" })).toBe(
      "That password is too weak — use at least 8 characters.",
    );
  });

  it("maps rate limiting", () => {
    expect(friendlyAuthError({ code: "over_request_rate_limit" })).toBe(
      "Too many attempts — wait a minute and try again.",
    );
  });

  it("treats a failed fetch as a network problem", () => {
    expect(friendlyAuthError(new TypeError("Failed to fetch"))).toBe(
      "Can't reach the server — check your connection and try again.",
    );
    expect(friendlyAuthError({ status: 0, message: "" })).toBe(
      "Can't reach the server — check your connection and try again.",
    );
  });

  it("falls back to a generic message and never leaks the raw error", () => {
    expect(friendlyAuthError({ code: "unexpected_failure", message: "boom" })).toBe(
      "Something went wrong — please try again.",
    );
    expect(friendlyAuthError(null)).toBe("Something went wrong — please try again.");
    expect(friendlyAuthError("string error")).toBe(
      "Something went wrong — please try again.",
    );
  });
});

describe("friendlyRpcError", () => {
  it("passes through messages the database wrote for end users (P0001)", () => {
    expect(
      friendlyRpcError({ code: "P0001", message: "You already belong to a company." }),
    ).toBe("You already belong to a company.");
  });

  it("does not pass through other database errors", () => {
    expect(
      friendlyRpcError({ code: "42501", message: "permission denied for table" }),
    ).toBe("Something went wrong — please try again.");
  });

  it("treats a failed fetch as a network problem", () => {
    expect(friendlyRpcError(new TypeError("Failed to fetch"))).toBe(
      "Can't reach the server — check your connection and try again.",
    );
  });
});
