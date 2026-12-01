// Proves Row Level Security keeps two companies' data apart.
//
// With the secret key it creates throwaway users (owner A, owner B, crew C
// in A's company), signs them in for real, runs every check, and deletes
// everything it created at the end — even when a check fails.
//
// Needs api/.env with SUPABASE_URL, SUPABASE_SECRET_KEY and
// SUPABASE_PUBLISHABLE_KEY. Run from the repo root: npm run test:rls

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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

const admin = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TABLES = ["organizations", "memberships", "projects", "tasks"] as const;
const TASK_TITLES = ["Demo old roof", "Install underlayment", "Lay shingles"];

const userIds: string[] = [];
const orgIds: string[] = [];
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
  // whether or not "Confirm email" is turned on in the project.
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

async function createOrganization(user: TestUser, name: string, fullName: string): Promise<string> {
  const { data, error } = await user.client.rpc("create_organization", {
    p_name: name,
    p_trade: "roofing",
    p_full_name: fullName,
  });
  if (error) throw new Error(`create_organization failed for ${name}: ${error.message}`);
  const orgId = data as string;
  orgIds.push(orgId);
  return orgId;
}

async function main() {
  console.log("Setting up: three users, two companies...");
  const a = await makeUser("owner A");
  const b = await makeUser("owner B");
  const c = await makeUser("crew C");

  const orgA = await createOrganization(a, "RLS Test Co A", "Owner A");
  const orgB = await createOrganization(b, "RLS Test Co B", "Owner B");

  // The browser can never write memberships; the API does it with the
  // secret key. The admin client stands in for the API here.
  const crewRow = await admin.from("memberships").insert({
    organization_id: orgA,
    user_id: c.id,
    role: "crew",
    full_name: "Crew C",
    email: c.email,
  });
  if (crewRow.error) throw new Error(`Could not add crew member: ${crewRow.error.message}`);

  console.log("\nCheck 1 — A creates a job with tasks and can read it back");
  const rpc = await a.client.rpc("create_project", {
    p_organization_id: orgA,
    p_name: "RLS test job",
    p_address: "1 Test Street",
    p_target_date: "2027-01-15",
    p_client_name: "Home Owner",
    p_client_phone: "555-0100",
    p_client_email: "homeowner@example.com",
    p_tasks: TASK_TITLES,
  });
  if (rpc.error) throw new Error(`create_project failed for A: ${rpc.error.message}`);
  const projectId = rpc.data as string;

  const aProject = await a.client.from("projects").select("id").eq("id", projectId);
  check(!aProject.error && aProject.data?.length === 1, "A reads the job", aProject.error?.message);

  const aTasks = await a.client
    .from("tasks")
    .select("id, title, position")
    .eq("project_id", projectId)
    .order("position");
  const titles = (aTasks.data ?? []).map((t) => t.title as string);
  check(
    JSON.stringify(titles) === JSON.stringify(TASK_TITLES),
    "A reads the three tasks in order",
    `got ${JSON.stringify(titles)}`,
  );
  const firstTaskId = aTasks.data?.[0]?.id as string;

  console.log("\nCheck 2 — B sees none of A's rows");
  const filterColumn = { organizations: "id" } as Record<string, string>;
  for (const table of TABLES) {
    const column = filterColumn[table] ?? "organization_id";
    const res = await b.client.from(table).select("id").eq(column, orgA);
    check(
      !res.error && (res.data ?? []).length === 0,
      `B reads 0 rows from ${table}`,
      res.error?.message ?? `got ${res.data?.length} row(s)`,
    );
  }

  console.log("\nCheck 3 — B cannot insert a task into A's job");
  const bInsert = await b.client.from("tasks").insert({
    organization_id: orgA,
    project_id: projectId,
    title: "Should never exist",
  });
  check(bInsert.error !== null, "insert with A's organization id is refused");

  // B is an owner — of company B. Tagging the task with their own
  // organization id must not let them reach A's project.
  const bSpoof = await b.client.from("tasks").insert({
    organization_id: orgB,
    project_id: projectId,
    title: "Should never exist",
  });
  check(bSpoof.error !== null, "insert with B's own organization id is refused too");

  console.log("\nCheck 4 — crew C can read but not create, delete or change");
  const cRead = await c.client.from("projects").select("id").eq("id", projectId);
  check(!cRead.error && cRead.data?.length === 1, "C reads A's job", cRead.error?.message);

  const cCreate = await c.client.rpc("create_project", {
    p_organization_id: orgA,
    p_name: "Crew should not create this",
    p_address: null,
    p_target_date: null,
    p_client_name: null,
    p_client_phone: null,
    p_client_email: null,
    p_tasks: [],
  });
  check(cCreate.error !== null, "C cannot create a job");

  const cDelete = await c.client.from("projects").delete().eq("id", projectId).select("id");
  check(!cDelete.error && (cDelete.data ?? []).length === 0, "C's delete touches 0 rows");
  const stillThere = await a.client.from("projects").select("id").eq("id", projectId);
  check(stillThere.data?.length === 1, "the job still exists for A");

  const cUpdate = await c.client
    .from("tasks")
    .update({ title: "Changed by crew" })
    .eq("id", firstTaskId)
    .select("id");
  check(!cUpdate.error && (cUpdate.data ?? []).length === 0, "C's task update touches 0 rows");
  const taskAfter = await a.client.from("tasks").select("title").eq("id", firstTaskId);
  check(taskAfter.data?.[0]?.title === TASK_TITLES[0], "the task title is unchanged");

  console.log("\nCheck 5 — A cannot create a second company");
  const secondOrg = await a.client.rpc("create_organization", {
    p_name: "RLS Test Co A2",
    p_trade: null,
    p_full_name: "Owner A",
  });
  check(
    secondOrg.error !== null && secondOrg.error.message.includes("already belong"),
    "second create_organization is refused",
    secondOrg.error?.message ?? "no error returned",
  );

  console.log("\nCheck 6 — someone not logged in reads nothing");
  const anon = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  for (const table of TABLES) {
    const res = await anon.from(table).select("id").limit(1);
    // Zero rows or a permission error both mean "reads nothing".
    check(
      res.error !== null || (res.data ?? []).length === 0,
      `signed-out read of ${table} returns nothing`,
    );
  }
}

async function cleanUp() {
  console.log("\nCleaning up test data...");
  if (orgIds.length > 0) {
    const del = await admin.from("organizations").delete().in("id", orgIds);
    if (del.error) console.error(`  Could not delete test organizations: ${del.error.message}`);
  }
  for (const id of userIds) {
    const del = await admin.auth.admin.deleteUser(id);
    if (del.error) console.error(`  Could not delete test user ${id}: ${del.error.message}`);
  }
}

try {
  await main();
} catch (err) {
  failures += 1;
  console.error(err instanceof Error ? err.message : err);
} finally {
  await cleanUp();
}

if (failures > 0) {
  console.error(`\n${failures} RLS check(s) FAILED`);
  process.exit(1);
}
console.log("\nAll RLS checks passed.");
