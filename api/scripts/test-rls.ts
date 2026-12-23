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
