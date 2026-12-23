import { describe, expect, test } from "vitest";

import {
  destination,
  resolveRedirect,
  type Area,
  type AuthSnapshot,
} from "./redirect";

function snapshot(partial: Partial<AuthSnapshot>): AuthSnapshot {
  return {
    signedIn: true,
    emailVerified: true,
    memberships: [],
    activeWorkspaceId: null,
    ...partial,
  };
}

const AREAS: Area[] = [
  "public",
  "verify",
  "reset",
  "onboarding",
  "activate",
  "workspace",
];

describe("signed out", () => {
  const auth = snapshot({ signedIn: false, emailVerified: false });

  test("may use public, verify and reset screens", () => {
    expect(resolveRedirect(auth, "public")).toBeNull();
    expect(resolveRedirect(auth, "verify")).toBeNull();
    expect(resolveRedirect(auth, "reset")).toBeNull();
  });

  test("is sent to /login everywhere else", () => {
    expect(resolveRedirect(auth, "onboarding")).toBe("/login");
    expect(resolveRedirect(auth, "activate")).toBe("/login");
    expect(resolveRedirect(auth, "workspace")).toBe("/login");
  });
});

describe("signed in but email not verified", () => {
  const auth = snapshot({ emailVerified: false });

  test("stays on /verify, everything else bounces there", () => {
    for (const area of AREAS) {
      const expected =
        area === "verify" || area === "reset" ? null : "/verify";
      expect(resolveRedirect(auth, area)).toBe(expected);
    }
  });
});

describe("verified with no membership", () => {
  const auth = snapshot({});

  test("destination is company onboarding", () => {
    expect(destination(auth)).toBe("/onboarding/company");
  });

  test("public and verify push to onboarding; onboarding is allowed", () => {
    expect(resolveRedirect(auth, "public")).toBe("/onboarding/company");
    expect(resolveRedirect(auth, "verify")).toBe("/onboarding/company");
    expect(resolveRedirect(auth, "onboarding")).toBeNull();
  });

  test("activate and workspace need a workspace first", () => {
    expect(resolveRedirect(auth, "activate")).toBe("/onboarding/company");
    expect(resolveRedirect(auth, "workspace")).toBe("/onboarding/company");
  });
});

describe("verified with a pending workspace", () => {
  const auth = snapshot({
    memberships: [{ workspaceId: "ws1", workspaceStatus: "pending_activation" }],
    activeWorkspaceId: "ws1",
  });

  test("destination is the activation step", () => {
    expect(destination(auth)).toBe("/onboarding/activate");
  });

  test("activate is allowed; workspace bounces to activate", () => {
    expect(resolveRedirect(auth, "activate")).toBeNull();
    expect(resolveRedirect(auth, "workspace")).toBe("/onboarding/activate");
    expect(resolveRedirect(auth, "public")).toBe("/onboarding/activate");
  });
});

describe("verified with an active workspace", () => {
  const auth = snapshot({
    memberships: [{ workspaceId: "ws1", workspaceStatus: "active" }],
    activeWorkspaceId: "ws1",
  });

  test("destination is the workspace home", () => {
    expect(destination(auth)).toBe("/w/ws1");
  });

  test("workspace is allowed; activate bounces home", () => {
    expect(resolveRedirect(auth, "workspace")).toBeNull();
    expect(resolveRedirect(auth, "activate")).toBe("/w/ws1");
    expect(resolveRedirect(auth, "public")).toBe("/w/ws1");
    expect(resolveRedirect(auth, "verify")).toBe("/w/ws1");
  });

  test("onboarding stays reachable for creating another workspace", () => {
    expect(resolveRedirect(auth, "onboarding")).toBeNull();
  });
});

describe("active-workspace resolution", () => {
  const memberships = [
    { workspaceId: "ws1", workspaceStatus: "active" },
    { workspaceId: "ws2", workspaceStatus: "pending_activation" },
  ];

  test("a remembered id wins", () => {
    expect(destination(snapshot({ memberships, activeWorkspaceId: "ws2" }))).toBe(
      "/onboarding/activate",
    );
    expect(destination(snapshot({ memberships, activeWorkspaceId: "ws1" }))).toBe(
      "/w/ws1",
    );
  });

  test("an unknown or missing id falls back to the first membership", () => {
    expect(
      destination(snapshot({ memberships, activeWorkspaceId: "gone" })),
    ).toBe("/w/ws1");
    expect(destination(snapshot({ memberships, activeWorkspaceId: null }))).toBe(
      "/w/ws1",
    );
  });

  test("a suspended active workspace still lands on its home screen", () => {
    const auth = snapshot({
      memberships: [{ workspaceId: "ws1", workspaceStatus: "suspended" }],
      activeWorkspaceId: "ws1",
    });
    expect(destination(auth)).toBe("/w/ws1");
    expect(resolveRedirect(auth, "workspace")).toBeNull();
  });
});
