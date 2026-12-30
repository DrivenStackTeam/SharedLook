// Proves Row Level Security keeps workspaces apart and the platform tables
// out of reach.
//
// With the secret key it creates throwaway users, signs them in for real with
// the publishable key, and checks both directions: members really can read
// their own workspace, roster, limits and profiles, and nobody can read or
// write across workspaces, touch the platform tables, or change the audit
// log. Activation codes are exercised through redeem_activation_code: one
// 'ok', then the same 'invalid' for used, expired, revoked, unknown and
// non-administrator.
//
// Everything created here is deleted at the end — rows and users — even when
// a check fails. The one exception is audit_log: it is append-only even for
// the service role (that's one of the checks), so the test's audit rows stay.
//
// Needs api/.env with SUPABASE_URL, SUPABASE_SECRET_KEY and
// SUPABASE_PUBLISHABLE_KEY. Run from the repo root: npm run test:rls

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeActivationCode } from "@sharedlook/shared";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Copy api/.env.example to api/.env and fill it in.`);
    process.exit(1);
  }
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SECRET_KEY = requireEnv("SUPABASE_SECRET_KEY");
const PUBLISHABLE_KEY = requireEnv("SUPABASE_PUBLISHABLE_KEY");

// This script creates and deletes real users, so it refuses to run against
// anything but the project the Supabase CLI is linked to.
const projectHost = new URL(SUPABASE_URL).host;
const refFile = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../supabase/.temp/project-ref",
);
if (existsSync(refFile)) {
  const linkedRef = readFileSync(refFile, "utf8").trim();
  if (!projectHost.startsWith(`${linkedRef}.`)) {
    console.error(
      `SUPABASE_URL points at ${projectHost}, but the Supabase CLI is linked to ` +
        `${linkedRef}. Fix api/.env before running test:rls.`,
    );
    process.exit(1);
  }
}
console.log(`Project: ${projectHost}`);

const admin = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const userIds: string[] = [];
const workspaceIds: string[] = [];
const codeIds: string[] = [];
let failures = 0;

function check(ok: boolean, name: string, detail?: string) {
  if (ok) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

interface TestUser {
  client: SupabaseClient;
  id: string;
  email: string;
}

async function makeUser(label: string): Promise<TestUser> {
  const email = `rls-test-${crypto.randomUUID()}@example.com`;
  const password = `Pw-${crypto.randomUUID()}`;

  // email_confirm marks the address confirmed, so the sign-in below works
  // with "Confirm email" turned on, and no email is ever sent.
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    throw new Error(`Could not create ${label}: ${created.error?.message}`);
  }
  userIds.push(created.data.user.id);

  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) {
    throw new Error(`Could not sign in ${label}: ${signIn.error.message}`);
  }

  return { client, id: created.data.user.id, email };
}

async function createWorkspace(user: TestUser, name: string): Promise<string> {
  const { data, error } = await user.client.rpc("create_workspace", {
    p_name: name,
    p_state: "CA",
    p_activities: ["install", "service"],
  });
  if (error) throw new Error(`create_workspace failed for ${name}: ${error.message}`);
  const id = data as string;
  workspaceIds.push(id);
  return id;
}

async function activate(workspaceId: string): Promise<void> {
  const { error } = await admin.rpc("platform_set_workspace_status", {
    p_workspace: workspaceId,
    p_status: "active",
  });
  if (error) throw new Error(`Could not activate workspace: ${error.message}`);
}

// An activation code the way platform.ts makes one, without printing it.
async function makeCode(options?: {
  plan?: string;
  seats?: number;
  uses?: number;
  expiresAt?: Date;
}): Promise<{ id: string; hash: string }> {
  const code = `SLK-${randomBytes(8).toString("hex").toUpperCase()}`;
  const hash = createHash("sha256").update(normalizeActivationCode(code)).digest("hex");
  const { data, error } = await admin.rpc("platform_create_activation_code", {
    p_code_hash: `\\x${hash}`,
    p_label: "rls-test",
    p_plan: options?.plan ?? "pilot",
    p_seat_limit: options?.seats ?? null,
    p_max_uses: options?.uses ?? 1,
    p_expires_at: (options?.expiresAt ?? new Date(Date.now() + 86_400_000)).toISOString(),
  });
  if (error) throw new Error(`platform_create_activation_code failed: ${error.message}`);
  const id = data as string;
  codeIds.push(id);
  return { id, hash };
}

async function redeem(workspaceId: string, hash: string, userId: string): Promise<string> {
  const { data, error } = await admin.rpc("redeem_activation_code", {
    p_workspace: workspaceId,
    p_code_hash: `\\x${hash}`,
    p_user: userId,
  });
  if (error) throw new Error(`redeem_activation_code errored: ${error.message}`);
  return data as string;
}

async function main() {
  console.log("Setting up: five users...");
  const admin1 = await makeUser("admin1"); // administrator of ws1, viewer in ws2
  const user2 = await makeUser("user2"); // administrator of ws2
  const user3 = await makeUser("user3"); // no memberships
  const user4 = await makeUser("user4"); // redeems successfully
  const user5 = await makeUser("user5"); // redeem failure cases

  console.log("\nCheck 1 — create_workspace validates and can run twice");
  const ws1 = await createWorkspace(admin1, "RLS Test Ws A");
  check(typeof ws1 === "string" && ws1.length > 0, "admin1 creates a workspace");

  const badState = await admin1.client.rpc("create_workspace", {
    p_name: "Bad state",
    p_state: "ZZ",
    p_activities: ["install"],
  });
  check(badState.error !== null, "a made-up state is refused");

  const badActivity = await admin1.client.rpc("create_workspace", {
    p_name: "Bad activity",
    p_state: "CA",
    p_activities: ["plumbing"],
  });
  check(badActivity.error !== null, "an unknown activity is refused");

  const noActivities = await admin1.client.rpc("create_workspace", {
    p_name: "No activities",
    p_state: "CA",
    p_activities: [],
  });
  check(noActivities.error !== null, "an empty activity list is refused");

  const ws1b = await createWorkspace(admin1, "RLS Test Ws A2");
  check(
    typeof ws1b === "string" && ws1b !== ws1,
    "the same person can create a second workspace",
  );

  const ws2 = await createWorkspace(user2, "RLS Test Ws B");

  console.log("\nCheck 2 — a member reads their own workspace (positive reads)");
  const pending = await admin1.client
    .from("workspaces")
    .select("id, name, status")
    .eq("id", ws1)
    .single();
  check(
    !pending.error && pending.data?.status === "pending_activation",
    "admin1 reads their pending workspace with its status",
    pending.error?.message,
  );

  await activate(ws1);
  await activate(ws2);

  // The browser never writes memberships; the API does it with the secret
  // key. The admin client stands in for the API here.
  const viewerRow = await admin
    .from("memberships")
    .insert({ workspace_id: ws2, user_id: admin1.id, role: "viewer" });
  if (viewerRow.error) throw new Error(`Could not add viewer: ${viewerRow.error.message}`);

  const ownRoster = await admin1.client
    .from("memberships")
    .select("user_id, role, is_owner")
    .eq("workspace_id", ws1);
  check(
    !ownRoster.error &&
      ownRoster.data?.length === 1 &&
      ownRoster.data[0].role === "administrator" &&
      ownRoster.data[0].is_owner === true,
    "admin1 reads their ws1 roster: one administrator, the owner",
    ownRoster.error?.message,
  );

  const viewerWorkspace = await admin1.client
    .from("workspaces")
    .select("id, name, status")
    .eq("id", ws2)
    .single();
  check(
    !viewerWorkspace.error && viewerWorkspace.data?.status === "active",
    "a viewer reads the other workspace's row",
    viewerWorkspace.error?.message,
  );

  const viewerRoster = await admin1.client
    .from("memberships")
    .select("user_id")
    .eq("workspace_id", ws2);
  check(
    !viewerRoster.error && viewerRoster.data?.length === 2,
    "a viewer reads the active workspace's roster (both members)",
    viewerRoster.error?.message ?? `got ${String(viewerRoster.data?.length)}`,
  );

  console.log("\nCheck 3 — cross-workspace reads are refused");
  const crossWs = await user2.client.from("workspaces").select("id").eq("id", ws1);
  check(!crossWs.error && crossWs.data?.length === 0, "user2 can't see ws1's workspace row");

  const crossMembers = await user2.client
    .from("memberships")
    .select("id")
    .eq("workspace_id", ws1);
  check(
    !crossMembers.error && crossMembers.data?.length === 0,
    "user2 can't see ws1's memberships",
  );

  const crossLimits = await user2.client
    .from("workspace_limits")
    .select("workspace_id")
    .eq("workspace_id", ws1);
  check(
    !crossLimits.error && crossLimits.data?.length === 0,
    "user2 can't see ws1's limits",
  );

  const nobodyWs = await user3.client.from("workspaces").select("id");
  check(
    !nobodyWs.error && nobodyWs.data?.length === 0,
    "a user with no memberships sees no workspaces at all",
  );

  console.log("\nCheck 4 — memberships and limits can't be written from the browser");
  const memberInsert = await admin1.client
    .from("memberships")
    .insert({ workspace_id: ws1, user_id: user3.id, role: "viewer" });
  check(memberInsert.error !== null, "memberships insert is refused");

  const memberUpdate = await admin1.client
    .from("memberships")
    .update({ role: "viewer" })
    .eq("workspace_id", ws1)
    .eq("user_id", admin1.id);
  check(memberUpdate.error !== null, "memberships update is refused");

  const memberDelete = await admin1.client
    .from("memberships")
    .delete()
    .eq("workspace_id", ws1);
  check(memberDelete.error !== null, "memberships delete is refused");

  const limitsInsert = await admin1.client
    .from("workspace_limits")
    .insert({ workspace_id: ws1b });
  check(limitsInsert.error !== null, "workspace_limits insert is refused");

  const limitsUpdate = await admin1.client
    .from("workspace_limits")
    .update({ seat_limit: 999 })
    .eq("workspace_id", ws1);
  check(limitsUpdate.error !== null, "workspace_limits update is refused");

  const wsInsert = await admin1.client
    .from("workspaces")
    .insert({ name: "Sneaky" });
  check(wsInsert.error !== null, "workspaces insert is refused");

  const statusUpdate = await admin1.client
    .from("workspaces")
    .update({ status: "closed" })
    .eq("id", ws1);
  check(statusUpdate.error !== null, "workspaces.status can't be set from the browser");

  const renamed = await admin1.client
    .from("workspaces")
    .update({ name: "RLS Test Ws A renamed" })
    .eq("id", ws1)
    .select("name")
    .single();
  check(
    !renamed.error && renamed.data?.name === "RLS Test Ws A renamed",
    "an administrator can rename their workspace (column grant works)",
    renamed.error?.message,
  );

  const crossRename = await user2.client
    .from("workspaces")
    .update({ name: "Hijacked" })
    .eq("id", ws1)
    .select("id");
  check(
    !crossRename.error && crossRename.data?.length === 0,
    "renaming another company's workspace touches no rows",
  );

  console.log("\nCheck 5 — limits are administrators-only");
  const ownLimits = await admin1.client
    .from("workspace_limits")
    .select("plan")
    .eq("workspace_id", ws1)
    .single();
  check(
    !ownLimits.error && ownLimits.data?.plan === "pilot",
    "an administrator reads their limits (plan pilot)",
    ownLimits.error?.message,
  );

  const viewerLimits = await admin1.client
    .from("workspace_limits")
    .select("workspace_id")
    .eq("workspace_id", ws2);
  check(
    !viewerLimits.error && viewerLimits.data?.length === 0,
    "a viewer can't read the workspace's limits",
  );

  console.log("\nCheck 6 — profiles");
  const profileInsert = await admin1.client
    .from("profiles")
    .insert({ user_id: admin1.id, full_name: "Admin One" });
  check(profileInsert.error === null, "a person creates their own profile", profileInsert.error?.message);

  const profileForOther = await admin1.client
    .from("profiles")
    .insert({ user_id: user2.id, full_name: "Impostor" });
  check(profileForOther.error !== null, "creating someone else's profile is refused");

  const user2Profile = await admin
    .from("profiles")
    .insert({ user_id: user2.id, full_name: "User Two" });
  if (user2Profile.error) throw new Error(`Could not seed user2 profile: ${user2Profile.error.message}`);

  const profileUpdate = await admin1.client
    .from("profiles")
    .update({ full_name: "Admin One Renamed" })
    .eq("user_id", admin1.id)
    .select("full_name")
    .single();
  check(
    !profileUpdate.error && profileUpdate.data?.full_name === "Admin One Renamed",
    "a person updates their own profile",
    profileUpdate.error?.message,
  );

  const otherUpdate = await admin1.client
    .from("profiles")
    .update({ full_name: "Hijacked" })
    .eq("user_id", user2.id)
    .select("user_id");
  check(
    !otherUpdate.error && otherUpdate.data?.length === 0,
    "updating someone else's profile touches no rows",
  );

  const idRewrite = await admin1.client
    .from("profiles")
    .update({ user_id: user3.id })
    .eq("user_id", admin1.id);
  check(idRewrite.error !== null, "profiles.user_id can't be changed (column grant)");

  const sharedRead = await user2.client
    .from("profiles")
    .select("full_name")
    .eq("user_id", admin1.id);
  check(
    !sharedRead.error && sharedRead.data?.length === 1,
    "someone who shares a workspace reads your profile",
    sharedRead.error?.message,
  );

  const strangerRead = await user3.client
    .from("profiles")
    .select("full_name")
    .eq("user_id", admin1.id);
  check(
    !strangerRead.error && strangerRead.data?.length === 0,
    "a stranger can't read your profile",
  );

  console.log("\nCheck 7 — platform tables are invisible to signed-in users");
  for (const table of ["platform_admins", "activation_codes", "audit_log"] as const) {
    const read = await admin1.client.from(table).select("*").limit(1);
    check(read.error !== null, `${table} select is refused`);
  }
  const adminInsert = await admin1.client
    .from("platform_admins")
    .insert({ user_id: admin1.id });
  check(adminInsert.error !== null, "platform_admins insert is refused");
  const codeInsert = await admin1.client
    .from("activation_codes")
    .insert({ code_hash: "\\x00" });
  check(codeInsert.error !== null, "activation_codes insert is refused");
  const auditInsert = await admin1.client
    .from("audit_log")
    .insert({ action: "forged" });
  check(auditInsert.error !== null, "audit_log insert is refused");

  const fnAsUser = await admin1.client.rpc("platform_add_admin", { p_user: admin1.id });
  check(fnAsUser.error !== null, "platform functions can't be called by a signed-in user");
  const redeemAsUser = await admin1.client.rpc("redeem_activation_code", {
    p_workspace: ws1,
    p_code_hash: "\\x00",
    p_user: admin1.id,
  });
  check(redeemAsUser.error !== null, "redeem_activation_code can't be called by a signed-in user");

  console.log("\nCheck 8 — the audit log is append-only, even for the service role");
  const auditRows = await admin
    .from("audit_log")
    .select("id, action")
    .eq("workspace_id", ws1)
    .eq("action", "workspace.create");
  check(
    !auditRows.error && auditRows.data?.length === 1,
    "create_workspace wrote its audit row",
    auditRows.error?.message,
  );
  const auditId = auditRows.data?.[0]?.id as number;

  const auditUpdate = await admin
    .from("audit_log")
    .update({ action: "tampered" })
    .eq("id", auditId);
  check(auditUpdate.error !== null, "audit_log update is refused for the service role");

  const auditDelete = await admin.from("audit_log").delete().eq("id", auditId);
  check(auditDelete.error !== null, "audit_log delete is refused for the service role");

  console.log("\nCheck 9 — suspension cuts access");
  const noReason = await admin.rpc("platform_set_workspace_status", {
    p_workspace: ws2,
    p_status: "suspended",
  });
  check(noReason.error !== null, "suspending without a reason is refused");

  const suspend = await admin.rpc("platform_set_workspace_status", {
    p_workspace: ws2,
    p_status: "suspended",
    p_reason: "rls test",
  });
  check(suspend.error === null, "the platform suspends ws2", suspend.error?.message);

  const suspendedWs = await user2.client
    .from("workspaces")
    .select("status")
    .eq("id", ws2)
    .single();
  check(
    !suspendedWs.error && suspendedWs.data?.status === "suspended",
    "a member still sees the workspace row, marked suspended",
    suspendedWs.error?.message,
  );

  const suspendedRoster = await user2.client
    .from("memberships")
    .select("user_id")
    .eq("workspace_id", ws2);
  check(
    !suspendedRoster.error &&
      suspendedRoster.data?.length === 1 &&
      suspendedRoster.data[0].user_id === user2.id,
    "a suspended workspace's roster shrinks to your own row",
  );

  const suspendedLimits = await user2.client
    .from("workspace_limits")
    .select("workspace_id")
    .eq("workspace_id", ws2);
  check(
    !suspendedLimits.error && suspendedLimits.data?.length === 0,
    "a suspended workspace's limits read nothing",
  );

  const reactivate = await admin.rpc("platform_set_workspace_status", {
    p_workspace: ws2,
    p_status: "active",
  });
  check(reactivate.error === null, "the platform reactivates ws2", reactivate.error?.message);

  const rosterBack = await user2.client
    .from("memberships")
    .select("user_id")
    .eq("workspace_id", ws2);
  check(
    !rosterBack.error && rosterBack.data?.length === 2,
    "reactivating brings the roster back",
  );

  console.log("\nCheck 10 — redeem_activation_code");
  const ws4 = await createWorkspace(user4, "RLS Test Ws D");
  const good = await makeCode({ plan: "professional", seats: 25 });

  check(await redeem(ws4, good.hash, user4.id) === "ok", "a valid code redeems once: 'ok'");

  const ws4After = await admin
    .from("workspaces")
    .select("status, activated_at")
    .eq("id", ws4)
    .single();
  check(
    !ws4After.error &&
      ws4After.data?.status === "active" &&
      ws4After.data?.activated_at !== null,
    "redeeming activates the workspace",
    ws4After.error?.message,
  );

  const ws4Limits = await admin
    .from("workspace_limits")
    .select("plan, seat_limit, activation_code_id")
    .eq("workspace_id", ws4)
    .single();
  check(
    !ws4Limits.error &&
      ws4Limits.data?.plan === "professional" &&
      ws4Limits.data?.seat_limit === 25 &&
      ws4Limits.data?.activation_code_id === good.id,
    "the code's plan and seat limit land on workspace_limits",
    ws4Limits.error?.message,
  );

  const goodRow = await admin
    .from("activation_codes")
    .select("use_count")
    .eq("id", good.id)
    .single();
  check(goodRow.data?.use_count === 1, "use_count went up by one");

  const ws5 = await createWorkspace(user5, "RLS Test Ws E");
  check(await redeem(ws5, good.hash, user5.id) === "invalid", "a used code: 'invalid'");

  const expired = await makeCode({ expiresAt: new Date(Date.now() - 60_000) });
  check(await redeem(ws5, expired.hash, user5.id) === "invalid", "an expired code: 'invalid'");

  const revoked = await makeCode();
  const revoke = await admin.rpc("platform_revoke_activation_code", { p_code: revoked.id });
  check(revoke.error === null, "the platform revokes a code", revoke.error?.message);
  check(await redeem(ws5, revoked.hash, user5.id) === "invalid", "a revoked code: 'invalid'");

  const unknownHash = createHash("sha256").update("no-such-code").digest("hex");
  check(await redeem(ws5, unknownHash, user5.id) === "invalid", "an unknown code: 'invalid'");

  const fresh = await makeCode();
  check(
    await redeem(ws5, fresh.hash, user3.id) === "invalid",
    "a non-member caller: 'invalid'",
  );
  const ws5Viewer = await admin
    .from("memberships")
    .insert({ workspace_id: ws5, user_id: admin1.id, role: "viewer" });
  if (ws5Viewer.error) throw new Error(`Could not add ws5 viewer: ${ws5Viewer.error.message}`);
  check(
    await redeem(ws5, fresh.hash, admin1.id) === "invalid",
    "a viewer (not an administrator): 'invalid'",
  );
  check(
    await redeem(ws5, fresh.hash, user5.id) === "ok",
    "the failed attempts didn't consume the code: the administrator still redeems it",
  );

  // ---------------------------------------------------------------------------
  // Projects, equipment, stages and the timeline (ws1 is active again here).
  // ---------------------------------------------------------------------------

  console.log("\nCheck 11 — projects: who sees and writes what");
  const manager1 = await makeUser("manager1"); // manager in ws1
  const manager2 = await makeUser("manager2"); // manager in ws1, never assigned
  const contrib1 = await makeUser("contrib1"); // contributor in ws1
  const viewer1 = await makeUser("viewer1"); // viewer in ws1

  for (const [u, name] of [
    [manager1, "Mia Manager"],
    [manager2, "Max Manager"],
    [contrib1, "Carl Contributor"],
    [viewer1, "Vera Viewer"],
  ] as const) {
    const p = await admin.from("profiles").insert({ user_id: u.id, full_name: name });
    if (p.error) throw new Error(`Could not seed profile for ${name}: ${p.error.message}`);
  }
  for (const [u, role] of [
    [manager1, "manager"],
    [manager2, "manager"],
    [contrib1, "contributor"],
    [viewer1, "viewer"],
  ] as const) {
    const m = await admin
      .from("memberships")
      .insert({ workspace_id: ws1, user_id: u.id, role });
    if (m.error) throw new Error(`Could not add ${role}: ${m.error.message}`);
  }

  const p1Res = await admin1.client.rpc("create_project", {
    p_workspace: ws1,
    p_name: "RLS P1",
    p_customer: "Harbor Grill",
    p_site_state: "IL",
  });
  check(
    !p1Res.error && typeof p1Res.data === "string",
    "an administrator creates a project through create_project",
    p1Res.error?.message,
  );
  const p1 = p1Res.data as string;

  const p2Res = await manager1.client.rpc("create_project", {
    p_workspace: ws1,
    p_name: "RLS P2",
  });
  check(
    !p2Res.error && typeof p2Res.data === "string",
    "a manager creates a project: insert … returning passes on the new row's own columns",
    p2Res.error?.message,
  );
  const p2 = p2Res.data as string;

  const directInsert = await manager1.client
    .from("projects")
    .insert({ workspace_id: ws1, name: "RLS P4 direct" })
    .select("id")
    .single();
  check(
    !directInsert.error && typeof directInsert.data?.id === "string",
    "a manager's direct insert … returning also passes",
    directInsert.error?.message,
  );

  const badSiteState = await admin1.client.rpc("create_project", {
    p_workspace: ws1,
    p_name: "Bad state",
    p_site_state: "ZZ",
  });
  check(badSiteState.error !== null, "a made-up site state is refused");

  const adminSees = await admin1.client.from("projects").select("id").eq("workspace_id", ws1);
  check(
    !adminSees.error && adminSees.data?.length === 3,
    "the administrator sees every project in the workspace",
    adminSees.error?.message ?? `got ${String(adminSees.data?.length)}`,
  );

  const mgrSees = await manager1.client.from("projects").select("id").eq("workspace_id", ws1);
  check(
    !mgrSees.error && mgrSees.data?.length === 2,
    "a manager sees only projects they created",
    `got ${String(mgrSees.data?.length)}`,
  );

  const assignMgr = await admin1.client
    .from("project_assignments")
    .insert({ project_id: p1, user_id: manager1.id, workspace_id: ws1, assigned_by: admin1.id });
  check(assignMgr.error === null, "a project administrator assigns a manager", assignMgr.error?.message);

  const mgrSeesAssigned = await manager1.client
    .from("projects")
    .select("id")
    .eq("workspace_id", ws1);
  check(
    mgrSeesAssigned.data?.length === 3,
    "after assignment the manager sees that project too",
  );

  const assignOutsider = await admin1.client
    .from("project_assignments")
    .insert({ project_id: p1, user_id: user2.id, workspace_id: ws1, assigned_by: admin1.id });
  check(assignOutsider.error !== null, "assigning someone who isn't a workspace member is refused");

  const assignByManager = await manager1.client
    .from("project_assignments")
    .insert([
      { project_id: p2, user_id: contrib1.id, workspace_id: ws1, assigned_by: manager1.id },
      { project_id: p2, user_id: viewer1.id, workspace_id: ws1, assigned_by: manager1.id },
    ]);
  check(
    assignByManager.error === null,
    "a manager assigns a contributor and a viewer to their project",
    assignByManager.error?.message,
  );

  const contribSees = await contrib1.client.from("projects").select("id");
  check(
    !contribSees.error && contribSees.data?.length === 1 && contribSees.data[0].id === p2,
    "a contributor sees only the project they're assigned to",
  );

  const contribCreate = await contrib1.client.rpc("create_project", {
    p_workspace: ws1,
    p_name: "Contrib project",
  });
  check(contribCreate.error !== null, "a contributor can't create a project");

  const contribRename = await contrib1.client
    .from("projects")
    .update({ name: "Hijacked" })
    .eq("id", p2)
    .select("id");
  check(
    !contribRename.error && contribRename.data?.length === 0,
    "a contributor's project update touches no rows",
  );

  const contribEquipment = await contrib1.client
    .from("equipment")
    .insert({ project_id: p2, workspace_id: ws1, tag: "X-1" });
  check(contribEquipment.error !== null, "a contributor can't add equipment");

  const viewerParticipant = await viewer1.client
    .from("participants")
    .insert({
      project_id: p2,
      workspace_id: ws1,
      type: "gc",
      full_name: "Nope",
      email: "nope@example.com",
      preferred_channel: "email",
    });
  check(viewerParticipant.error !== null, "a viewer can't add a participant");

  const crossProjects = await user2.client.from("projects").select("id").eq("workspace_id", ws1);
  check(
    !crossProjects.error && crossProjects.data?.length === 0,
    "another workspace's administrator sees none of ws1's projects",
  );

  const strangerProjects = await user3.client.from("projects").select("id");
  check(
    !strangerProjects.error && strangerProjects.data?.length === 0,
    "a user with no memberships sees no projects",
  );

  console.log("\nCheck 12 — templates and the stage chain");
  const tpls = await manager1.client
    .from("checklist_templates")
    .select("id, name, stage_kind")
    .is("workspace_id", null);
  check(
    !tpls.error && tpls.data?.length === 4,
    "an active member reads the four global templates",
    tpls.error?.message ?? `got ${String(tpls.data?.length)}`,
  );
  const tplSite = tpls.data?.find((t) => t.stage_kind === "site_readiness")?.id as string;
  const tplInstall = tpls.data?.find((t) => t.stage_kind === "install")?.id as string;

  const strangerTpls = await user3.client.from("checklist_templates").select("id");
  check(
    !strangerTpls.error && strangerTpls.data?.length === 0,
    "a user with no memberships sees no templates",
  );

  const tplHack = await manager1.client
    .from("checklist_templates")
    .update({ name: "Hacked" })
    .eq("id", tplSite)
    .select("id");
  check(
    !tplHack.error && tplHack.data?.length === 0,
    "editing a global template touches no rows",
  );

  const tplGlobalInsert = await manager1.client
    .from("checklist_templates")
    .insert({ name: "Fake global", stage_kind: "custom" });
  check(tplGlobalInsert.error !== null, "creating a global template from the browser is refused");

  const tplOwn = await manager1.client
    .from("checklist_templates")
    .insert({ workspace_id: ws1, name: "Our own", stage_kind: "custom" })
    .select("id")
    .single();
  check(
    tplOwn.error === null,
    "a manager saves a workspace template",
    tplOwn.error?.message,
  );

  const stage1Res = await manager1.client.rpc("add_stage", {
    p_project: p2,
    p_template: tplSite,
  });
  check(
    !stage1Res.error && typeof stage1Res.data === "string",
    "add_stage copies a template into a locked stage",
    stage1Res.error?.message,
  );
  const stage1 = stage1Res.data as string;

  const stage2Res = await manager1.client.rpc("add_stage", {
    p_project: p2,
    p_template: tplInstall,
  });
  const stage2 = stage2Res.data as string;

  const itemCount = await manager1.client
    .from("checklist_items")
    .select("id", { count: "exact", head: true })
    .eq("project_id", p2);
  check(
    itemCount.count === 20,
    "the template items were copied (10 + 10)",
    `got ${String(itemCount.count)}`,
  );

  const contribStage = await contrib1.client.rpc("add_stage", {
    p_project: p2,
    p_template: tplSite,
  });
  check(contribStage.error !== null, "a contributor can't add a stage");

  const rename1 = await manager1.client.rpc("rename_stage", {
    p_stage: stage1,
    p_name: "Site ready",
  });
  check(rename1.error === null, "rename_stage works on a locked stage", rename1.error?.message);

  const move2 = await manager1.client.rpc("move_stage", { p_stage: stage2, p_position: 1 });
  check(move2.error === null, "move_stage reorders the chain", move2.error?.message);

  const order = await manager1.client
    .from("stages")
    .select("id, position")
    .eq("project_id", p2)
    .order("position");
  check(
    order.data?.[0]?.id === stage2 && order.data?.[1]?.id === stage1,
    "the positions really swapped",
  );

  const checklist1Res = await manager1.client
    .from("checklists")
    .select("id, title")
    .eq("stage_id", stage1)
    .single();
  const checklist1 = checklist1Res.data?.id as string;
  const checklist2Res = await manager1.client
    .from("checklists")
    .select("id")
    .eq("stage_id", stage2)
    .single();
  const checklist2 = checklist2Res.data?.id as string;

  const newItem = await manager1.client.rpc("add_checklist_item", {
    p_checklist: checklist1,
    p_text: "Extra check",
  });
  check(
    !newItem.error && typeof newItem.data === "string",
    "add_checklist_item works on a locked stage",
    newItem.error?.message,
  );
  const editItem = await manager1.client.rpc("update_checklist_item", {
    p_item: newItem.data as string,
    p_text: "Extra check, edited",
    p_requires_photo: true,
  });
  check(editItem.error === null, "update_checklist_item works", editItem.error?.message);
  const dropItem = await manager1.client.rpc("remove_checklist_item", {
    p_item: newItem.data as string,
  });
  check(dropItem.error === null, "remove_checklist_item works", dropItem.error?.message);

  console.log("\nCheck 13 — equipment_internal is administrators and project managers only");
  const e1Res = await admin1.client
    .from("equipment")
    .insert({ project_id: p1, workspace_id: ws1, tag: "WIC-1", manufacturer: "Polar Line", model: "PL-200" })
    .select("id")
    .single();
  check(e1Res.error === null, "an administrator adds equipment", e1Res.error?.message);
  const e1 = e1Res.data?.id as string;

  const e1Internal = await admin1.client
    .from("equipment_internal")
    .insert({ equipment_id: e1, workspace_id: ws1, unit_cost_cents: 129900, sell_price_cents: 189900 });
  check(e1Internal.error === null, "the administrator writes its internal figures", e1Internal.error?.message);

  const unassignedMgrEq = await manager2.client.from("equipment").select("id").eq("id", e1);
  check(
    !unassignedMgrEq.error && unassignedMgrEq.data?.length === 0,
    "an unassigned manager can't even see the project's equipment",
  );
  const unassignedMgrInternal = await manager2.client
    .from("equipment_internal")
    .select("equipment_id")
    .eq("equipment_id", e1);
  check(
    !unassignedMgrInternal.error && unassignedMgrInternal.data?.length === 0,
    "an unassigned manager reads no internal figures",
  );

  const assignedMgrInternal = await manager1.client
    .from("equipment_internal")
    .select("unit_cost_cents")
    .eq("equipment_id", e1)
    .single();
  check(
    !assignedMgrInternal.error && assignedMgrInternal.data?.unit_cost_cents === 129900,
    "the assigned manager reads internal figures",
    assignedMgrInternal.error?.message,
  );
  const assignedMgrUpdates = await manager1.client
    .from("equipment_internal")
    .update({ sell_price_cents: 199900 })
    .eq("equipment_id", e1)
    .select("sell_price_cents")
    .single();
  check(
    !assignedMgrUpdates.error && assignedMgrUpdates.data?.sell_price_cents === 199900,
    "the assigned manager updates internal figures",
    assignedMgrUpdates.error?.message,
  );

  const e2Res = await manager1.client
    .from("equipment")
    .insert({ project_id: p2, workspace_id: ws1, tag: "MX-9", manufacturer: "FrostWorks", model: "FW-450" })
    .select("id")
    .single();
  const e2 = e2Res.data?.id as string;
  const e2Internal = await manager1.client
    .from("equipment_internal")
    .insert({ equipment_id: e2, workspace_id: ws1, unit_cost_cents: 455000 });
  check(e2Internal.error === null, "a manager writes internal figures on their project", e2Internal.error?.message);

  const contribReadsEq = await contrib1.client.from("equipment").select("id").eq("id", e2);
  check(
    contribReadsEq.data?.length === 1,
    "an assigned contributor reads the equipment row",
  );
  const contribInternal = await contrib1.client
    .from("equipment_internal")
    .select("equipment_id")
    .eq("equipment_id", e2);
  check(
    !contribInternal.error && contribInternal.data?.length === 0,
    "an assigned contributor reads no internal figures",
  );
  const viewerInternal = await viewer1.client
    .from("equipment_internal")
    .select("equipment_id")
    .eq("equipment_id", e2);
  check(
    !viewerInternal.error && viewerInternal.data?.length === 0,
    "an assigned viewer reads no internal figures",
  );
  const contribInternalWrite = await contrib1.client
    .from("equipment_internal")
    .insert({ equipment_id: e2, workspace_id: ws1, unit_cost_cents: 1 });
  check(contribInternalWrite.error !== null, "an assigned contributor can't write internal figures");

  console.log("\nCheck 14 — cross-project pairs are unrepresentable (composite FKs)");
  const mariaRes = await manager1.client
    .from("participants")
    .insert({
      project_id: p2,
      workspace_id: ws1,
      type: "gc",
      full_name: "Maria Lopez",
      company_name: "Northline Builders",
      email: "maria@example.com",
      preferred_channel: "email",
    })
    .select("id")
    .single();
  check(mariaRes.error === null, "a manager adds a participant", mariaRes.error?.message);
  const maria = mariaRes.data?.id as string;

  const p1StageRes = await admin1.client.rpc("add_stage", { p_project: p1, p_template: tplSite });
  const p1Stage = p1StageRes.data as string;
  const p1ChecklistRes = await admin1.client
    .from("checklists")
    .select("id")
    .eq("stage_id", p1Stage)
    .single();
  const p1Checklist = p1ChecklistRes.data?.id as string;

  const assignCross = await admin1.client.rpc("set_checklist_participant", {
    p_checklist: p1Checklist,
    p_participant: maria,
  });
  check(assignCross.error !== null, "set_checklist_participant refuses a participant from another project");

  const assignCrossDirect = await admin1.client
    .from("checklists")
    .update({ participant_id: maria })
    .eq("id", p1Checklist);
  check(
    assignCrossDirect.error !== null,
    "the direct update is refused too: same workspace, another project",
  );

  // Another workspace entirely.
  const p3Res = await user2.client
    .from("projects")
    .insert({ workspace_id: ws2, name: "RLS P3 other ws" })
    .select("id")
    .single();
  const p3 = p3Res.data?.id as string;
  const e3Res = await user2.client
    .from("equipment")
    .insert({ project_id: p3, workspace_id: ws2, tag: "OW-1" })
    .select("id")
    .single();
  const e3 = e3Res.data?.id as string;

  const tickCrossWs = await admin1.client
    .from("checklist_equipment")
    .insert({ checklist_id: p1Checklist, equipment_id: e3, project_id: p1, workspace_id: ws1 });
  check(tickCrossWs.error !== null, "ticking another workspace's equipment is refused");

  const tickCrossProject = await admin1.client
    .from("checklist_equipment")
    .insert({ checklist_id: p1Checklist, equipment_id: e2, project_id: p1, workspace_id: ws1 });
  check(tickCrossProject.error !== null, "ticking another project's equipment is refused");

  const p1ItemRes = await admin1.client
    .from("checklist_items")
    .select("id")
    .eq("checklist_id", p1Checklist)
    .limit(1)
    .single();
  const itemCross = await admin1.client
    .from("checklist_items")
    .update({ equipment_id: e2 })
    .eq("id", p1ItemRes.data?.id as string);
  check(itemCross.error !== null, "pointing a checklist item at another project's equipment is refused");

  const tickOwn = await admin1.client.rpc("set_checklist_equipment", {
    p_checklist: p1Checklist,
    p_equipment: [e1],
  });
  check(tickOwn.error === null, "set_checklist_equipment works with the project's own equipment", tickOwn.error?.message);

  const assignOwn = await manager1.client.rpc("set_checklist_participant", {
    p_checklist: checklist1,
    p_participant: maria,
  });
  check(assignOwn.error === null, "set_checklist_participant works within the project", assignOwn.error?.message);

  console.log("\nCheck 15 — stage structure can't change once a stage isn't locked");
  const open2 = await admin.from("stages").update({ status: "open" }).eq("id", stage2);
  check(open2.error === null, "(setup) the service role opens a stage", open2.error?.message);

  const renameOpen = await manager1.client.rpc("rename_stage", {
    p_stage: stage2,
    p_name: "Nope",
  });
  check(renameOpen.error !== null, "rename_stage refuses an open stage");

  const moveWhileOpen = await manager1.client.rpc("move_stage", { p_stage: stage1, p_position: 1 });
  check(moveWhileOpen.error !== null, "move_stage refuses while any stage is released");

  const removeOpen = await manager1.client.rpc("remove_stage", { p_stage: stage2 });
  check(removeOpen.error !== null, "remove_stage refuses an open stage");

  const addItemOpen = await manager1.client.rpc("add_checklist_item", {
    p_checklist: checklist2,
    p_text: "Nope",
  });
  check(addItemOpen.error !== null, "add_checklist_item refuses an open stage");

  const directRenameOpen = await manager1.client
    .from("stages")
    .update({ name: "Nope" })
    .eq("id", stage2)
    .select("id");
  check(
    !directRenameOpen.error && directRenameOpen.data?.length === 0,
    "a direct rename of an open stage touches no rows",
  );

  const directItemOpen = await manager1.client.from("checklist_items").insert({
    checklist_id: checklist2,
    project_id: p2,
    workspace_id: ws1,
    position: 99,
    text: "Nope",
  });
  check(directItemOpen.error !== null, "a direct item insert on an open stage is refused");

  const renameLocked = await manager1.client.rpc("rename_stage", {
    p_stage: stage1,
    p_name: "Site ready again",
  });
  check(renameLocked.error === null, "a still-locked stage still edits", renameLocked.error?.message);

  const statusFromBrowser = await admin1.client
    .from("stages")
    .update({ status: "locked" })
    .eq("id", stage2);
  check(statusFromBrowser.error !== null, "stages.status can't be set from the browser (column grant)");

  const timelineForged = await admin1.client.from("timeline_events").insert({
    workspace_id: ws1,
    project_id: p1,
    type: "forged",
    summary: "Forged event",
  });
  check(timelineForged.error !== null, "a direct timeline insert is refused (guard trigger)");

  const relock = await admin.from("stages").update({ status: "locked" }).eq("id", stage2);
  if (relock.error) throw new Error(`Could not re-lock stage: ${relock.error.message}`);

  console.log("\nCheck 16 — remove_stage runs under the caller's own grants");
  const removed = await manager1.client.rpc("remove_stage", { p_stage: stage2 });
  check(removed.error === null, "a manager removes a locked stage", removed.error?.message);

  const goneChecklists = await admin.from("checklists").select("id").eq("stage_id", stage2);
  const goneItems = await admin.from("checklist_items").select("id").eq("checklist_id", checklist2);
  check(
    goneChecklists.data?.length === 0 && goneItems.data?.length === 0,
    "its checklist and items are gone",
  );
  const renumbered = await manager1.client
    .from("stages")
    .select("id, position")
    .eq("project_id", p2);
  check(
    renumbered.data?.length === 1 && renumbered.data[0].position === 1,
    "the remaining stage was renumbered to position 1",
  );

  console.log("\nCheck 17 — the timeline tells the whole story, names only");
  const importRes = await manager1.client.rpc("import_equipment", {
    p_project: p2,
    p_rows: [
      { tag: "DM-1", manufacturer: "WashPro", model: "WD-66", quantity: 1, unit_cost_cents: 755000, sell_price_cents: 955000 },
      { tag: "IM-2", manufacturer: "CrystalIce", model: "CI-320" },
    ],
  });
  const importData = importRes.data as { batch_id?: string; count?: number } | null;
  check(
    !importRes.error && importData?.count === 2 && typeof importData.batch_id === "string",
    "import_equipment imports 2 rows under one batch id",
    importRes.error?.message,
  );

  const batchRows = await manager1.client
    .from("equipment")
    .select("import_batch_id")
    .eq("project_id", p2)
    .eq("source", "csv");
  check(
    batchRows.data?.length === 2 &&
      batchRows.data.every((r) => r.import_batch_id === importData?.batch_id),
    "both rows carry that batch id",
  );

  const contribImport = await contrib1.client.rpc("import_equipment", {
    p_project: p2,
    p_rows: [{ tag: "X-9", model: "M" }],
  });
  check(contribImport.error !== null, "a contributor can't import equipment");

  const tooMany = await manager1.client.rpc("import_equipment", {
    p_project: p2,
    p_rows: Array.from({ length: 501 }, (_, i) => ({ tag: `T-${String(i)}` })),
  });
  check(tooMany.error !== null, "an import over 500 rows is refused");

  const mariaDelete = await manager1.client.from("participants").delete().eq("id", maria);
  check(mariaDelete.error !== null, "a participant delete from the browser is refused (soft remove only)");

  const mariaRemove = await manager1.client
    .from("participants")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", maria)
    .select("id");
  check(
    !mariaRemove.error && mariaRemove.data?.length === 1,
    "a manager soft-removes a participant",
    mariaRemove.error?.message,
  );

  const unassigned = await manager1.client
    .from("checklists")
    .select("participant_id")
    .eq("id", checklist1)
    .single();
  check(
    unassigned.data?.participant_id === null,
    "the removal cleared the checklist assignment",
  );

  const dropE2 = await manager1.client.from("equipment").delete().eq("id", e2);
  check(dropE2.error === null, "a manager removes an equipment item", dropE2.error?.message);

  const timeline = await manager1.client
    .from("timeline_events")
    .select("type, summary, actor_name")
    .eq("project_id", p2)
    .order("created_at");
  check(!timeline.error && (timeline.data?.length ?? 0) > 0, "the manager reads the timeline", timeline.error?.message);
  const events = timeline.data ?? [];
  const byType = (t: string) => events.filter((e) => e.type === t);

  check(
    byType("project_created").length === 1 &&
      byType("project_created")[0].summary === "Mia Manager created the project",
    "project_created carries the creator's name",
    byType("project_created")[0]?.summary,
  );
  check(byType("stage_added").length === 2, "both add_stage calls logged");
  check(byType("stage_renamed").length === 2, "both renames logged");
  check(byType("stage_moved").length === 1, "the reorder logged");
  check(byType("stage_removed").length === 1, "the removal logged");
  check(
    byType("checklist_item_added").length === 1 &&
      byType("checklist_item_edited").length === 1 &&
      byType("checklist_item_removed").length === 1,
    "item edits logged without the item text",
  );
  check(
    byType("checklist_assigned")[0]?.summary.includes("Maria Lopez") === true,
    "the assignment names the participant",
  );
  check(
    byType("participant_added").length === 1 &&
      byType("participant_added")[0].summary ===
        "Mia Manager added Maria Lopez (Northline Builders) as the GC",
    "participant_added is a fixed names-only template",
    byType("participant_added")[0]?.summary,
  );
  check(
    byType("participant_removed").length === 1 &&
      byType("participant_removed")[0].summary === "Mia Manager removed Maria Lopez (Northline Builders)",
    "participant_removed logged",
    byType("participant_removed")[0]?.summary,
  );
  check(
    byType("equipment_added").length === 1 &&
      byType("equipment_added")[0].summary === "Mia Manager added MX-9",
    "a manual equipment add names the item",
    byType("equipment_added")[0]?.summary,
  );
  check(
    byType("equipment_imported").length === 1 &&
      byType("equipment_imported")[0].summary ===
        "Mia Manager imported 2 equipment items from a CSV file",
    "the CSV import logged exactly one counted row",
    byType("equipment_imported")[0]?.summary,
  );
  check(
    byType("equipment_removed").length === 1 &&
      byType("equipment_removed")[0].summary === "Mia Manager removed MX-9",
    "the equipment removal logged",
    byType("equipment_removed")[0]?.summary,
  );
  check(
    byType("staff_assigned").length === 2 &&
      byType("staff_assigned").every((e) => !e.summary.includes("Mia Manager added Mia Manager")),
    "both staff assignments logged; the creator's self-assignment isn't",
  );
  const priceLeak = events.some((e) =>
    ["4550", "7550", "9550", "1299", "1999", "$"].some((needle) => e.summary.includes(needle)),
  );
  check(!priceLeak, "no timeline summary contains a price");

  const outsiderTimeline = await user2.client
    .from("timeline_events")
    .select("id")
    .eq("project_id", p2);
  check(
    !outsiderTimeline.error && outsiderTimeline.data?.length === 0,
    "another workspace reads none of the timeline",
  );

  console.log("\nCheck 18 — suspension hides projects everywhere");
  const suspendWs1 = await admin.rpc("platform_set_workspace_status", {
    p_workspace: ws1,
    p_status: "suspended",
    p_reason: "rls test",
  });
  if (suspendWs1.error) throw new Error(`Could not suspend ws1: ${suspendWs1.error.message}`);

  const suspendedProjects = await admin1.client.from("projects").select("id").eq("workspace_id", ws1);
  const suspendedStages = await manager1.client.from("stages").select("id").eq("project_id", p2);
  const suspendedEquipment = await admin1.client.from("equipment").select("id").eq("project_id", p1);
  const suspendedTimeline = await manager1.client.from("timeline_events").select("id").eq("project_id", p2);
  check(
    suspendedProjects.data?.length === 0 &&
      suspendedStages.data?.length === 0 &&
      suspendedEquipment.data?.length === 0 &&
      suspendedTimeline.data?.length === 0,
    "a suspended workspace's projects, stages, equipment and timeline disappear",
  );
  const suspendedCreate = await admin1.client.rpc("create_project", {
    p_workspace: ws1,
    p_name: "While suspended",
  });
  check(suspendedCreate.error !== null, "creating a project in a suspended workspace is refused");

  const reactivateWs1 = await admin.rpc("platform_set_workspace_status", {
    p_workspace: ws1,
    p_status: "active",
  });
  if (reactivateWs1.error) throw new Error(`Could not reactivate ws1: ${reactivateWs1.error.message}`);
  const backAgain = await admin1.client.from("projects").select("id").eq("workspace_id", ws1);
  check(backAgain.data?.length === 3, "reactivating brings the projects back");
}

async function cleanup() {
  console.log("\nCleaning up...");
  if (workspaceIds.length > 0) {
    const { error } = await admin.from("workspaces").delete().in("id", workspaceIds);
    if (error) console.error(`  cleanup: workspaces — ${error.message}`);
  }
  if (codeIds.length > 0) {
    const { error } = await admin.from("activation_codes").delete().in("id", codeIds);
    if (error) console.error(`  cleanup: activation_codes — ${error.message}`);
  }
  for (const id of userIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.error(`  cleanup: user ${id} — ${error.message}`);
  }
  // audit_log rows stay: the table is append-only by design, service role
  // included, and that immutability is one of the checks above.
}

try {
  await main();
} catch (cause) {
  failures += 1;
  console.error(`\nAborted: ${cause instanceof Error ? cause.message : String(cause)}`);
} finally {
  await cleanup();
}

if (failures > 0) {
  console.error(`\n${failures} RLS check(s) FAILED`);
  process.exit(1);
}
console.log("\nAll RLS checks passed.");
