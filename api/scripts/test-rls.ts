// Proves Row Level Security keeps two companies' data apart.
//
// With the secret key it creates throwaway users (owner A, owner B, crew C
// and crew D in A's company), signs them in for real, runs every check, and
// deletes everything it created at the end — rows, storage files and users —
// even when a check fails.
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

const TABLES = [
  "organizations",
  "memberships",
  "projects",
  "tasks",
  "captures",
  "capture_media",
  "activity",
] as const;
const TASK_TITLES = ["Demo old roof", "Install underlayment", "Lay shingles"];

// A few PNG header bytes stand in for a real photo. Storage checks the
// declared content type against the bucket's allowed list, not the bytes.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const userIds: string[] = [];
const orgIds: string[] = [];
const uploadedPaths: string[] = [];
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
  console.log("Setting up: four users, two companies...");
  const a = await makeUser("owner A");
  const b = await makeUser("owner B");
  const c = await makeUser("crew C");
  const d = await makeUser("crew D");

  const orgA = await createOrganization(a, "RLS Test Co A", "Owner A");
  const orgB = await createOrganization(b, "RLS Test Co B", "Owner B");

  // The browser can never write memberships; the API does it with the
  // secret key. The admin client stands in for the API here.
  const crewRows = await admin.from("memberships").insert([
    { organization_id: orgA, user_id: c.id, role: "crew", full_name: "Crew C", email: c.email },
    { organization_id: orgA, user_id: d.id, role: "crew", full_name: "Crew D", email: d.email },
  ]);
  if (crewRows.error) throw new Error(`Could not add crew members: ${crewRows.error.message}`);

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
    // Zero rows or a permission denial (42501) both mean "reads nothing".
    // Any other error — like PGRST205, table not found — is a failure, not
    // a denial: it once let a missing table pass this check.
    const empty = res.error === null && (res.data ?? []).length === 0;
    const denied = res.error?.code === "42501";
    check(
      empty || denied,
      `signed-out read of ${table} returns nothing`,
      res.error ? `${res.error.code}: ${res.error.message}` : `got ${res.data?.length} row(s)`,
    );
  }

  console.log("\nCaptures 1 — C drafts a capture with a file; A can read all of it");
  const capIns = await c.client
    .from("captures")
    .insert({
      organization_id: orgA,
      project_id: projectId,
      author_id: c.id,
      note_text: "Bathroom tile is done",
      idempotency_key: crypto.randomUUID(),
    })
    .select("id")
    .single();
  if (capIns.error || !capIns.data) {
    throw new Error(`C could not create a draft capture: ${capIns.error?.message}`);
  }
  const captureId = capIns.data.id as string;

  const filePath = `${orgA}/${projectId}/${captureId}/site.png`;
  uploadedPaths.push(filePath);
  const upload = await c.client.storage
    .from("captures")
    .upload(filePath, PNG_BYTES, { contentType: "image/png", upsert: false });
  check(upload.error === null, "C uploads a file into the capture's folder", upload.error?.message);

  const mediaIns = await c.client.from("capture_media").insert({
    organization_id: orgA,
    capture_id: captureId,
    kind: "photo",
    storage_path: filePath,
    mime_type: "image/png",
    size_bytes: PNG_BYTES.byteLength,
    position: 1,
  });
  check(mediaIns.error === null, "C records the file on the capture", mediaIns.error?.message);

  // A media row must point into its own capture's folder: the API later
  // downloads whatever path the row names, with the secret key.
  const pathOtherCapture = await c.client.from("capture_media").insert({
    organization_id: orgA,
    capture_id: captureId,
    kind: "photo",
    storage_path: `${orgA}/${projectId}/${crypto.randomUUID()}/sneaky.png`,
  });
  check(pathOtherCapture.error !== null, "a media row pointing at another capture's folder is refused");

  const pathOtherCompany = await c.client.from("capture_media").insert({
    organization_id: orgA,
    capture_id: captureId,
    kind: "photo",
    storage_path: `${orgB}/${projectId}/${captureId}/sneaky.png`,
  });
  check(pathOtherCompany.error !== null, "a media row pointing into company B's folder is refused");

  const aCapture = await a.client.from("captures").select("id").eq("id", captureId);
  check(!aCapture.error && aCapture.data?.length === 1, "A reads C's capture", aCapture.error?.message);
  const aMedia = await a.client.from("capture_media").select("id").eq("capture_id", captureId);
  check(!aMedia.error && aMedia.data?.length === 1, "A reads the media row", aMedia.error?.message);
  const aFile = await a.client.storage.from("captures").download(filePath);
  check(aFile.error === null, "A downloads the file", aFile.error?.message);

  console.log("\nCaptures 2 — company B is locked out");
  const bCapture = await b.client.from("captures").select("id").eq("id", captureId);
  check(
    !bCapture.error && (bCapture.data ?? []).length === 0,
    "B reads 0 capture rows",
    bCapture.error?.message ?? `got ${bCapture.data?.length} row(s)`,
  );
  const bMedia = await b.client.from("capture_media").select("id").eq("capture_id", captureId);
  check(
    !bMedia.error && (bMedia.data ?? []).length === 0,
    "B reads 0 media rows",
    bMedia.error?.message ?? `got ${bMedia.data?.length} row(s)`,
  );
  const bFile = await b.client.storage.from("captures").download(filePath);
  check(bFile.error !== null, "B cannot download the file");

  const bUploadPath = `${orgA}/${projectId}/${captureId}/intruder.png`;
  uploadedPaths.push(bUploadPath);
  const bUpload = await b.client.storage
    .from("captures")
    .upload(bUploadPath, PNG_BYTES, { contentType: "image/png", upsert: false });
  check(bUpload.error !== null, "B cannot upload into A's folder");

  // B's own job exists, but C is not in B's company.
  const bRpc = await b.client.rpc("create_project", {
    p_organization_id: orgB,
    p_name: "B's job",
    p_address: null,
    p_target_date: null,
    p_client_name: null,
    p_client_phone: null,
    p_client_email: null,
    p_tasks: [],
  });
  if (bRpc.error) throw new Error(`create_project failed for B: ${bRpc.error.message}`);
  const projectBId = bRpc.data as string;

  const cOnBJob = await c.client.from("captures").insert({
    organization_id: orgB,
    project_id: projectBId,
    author_id: c.id,
    idempotency_key: crypto.randomUUID(),
  });
  check(cOnBJob.error !== null, "C cannot create a capture on B's job");

  const cSpoof = await c.client.from("captures").insert({
    organization_id: orgA,
    project_id: projectBId,
    author_id: c.id,
    idempotency_key: crypto.randomUUID(),
  });
  check(cSpoof.error !== null, "C cannot attach B's job under A's company id either");

  console.log("\nCaptures 3 — crew don't see each other's captures");
  const dCapture = await d.client.from("captures").select("id").eq("id", captureId);
  check(
    !dCapture.error && (dCapture.data ?? []).length === 0,
    "crew D reads 0 rows of C's capture",
    dCapture.error?.message ?? `got ${dCapture.data?.length} row(s)`,
  );
  const dMedia = await d.client.from("capture_media").select("id").eq("capture_id", captureId);
  check(
    !dMedia.error && (dMedia.data ?? []).length === 0,
    "crew D reads 0 media rows",
    dMedia.error?.message ?? `got ${dMedia.data?.length} row(s)`,
  );
  const dFile = await d.client.storage.from("captures").download(filePath);
  check(dFile.error !== null, "crew D cannot download the file");

  console.log("\nCaptures 4 — writes stop once the draft is submitted");
  // Submitting is the API's job: the author may edit a draft, but the row
  // must still be a draft afterwards.
  const cSubmit = await c.client
    .from("captures")
    .update({ status: "pending" })
    .eq("id", captureId)
    .select("id");
  check(
    cSubmit.error !== null || (cSubmit.data ?? []).length === 0,
    "C cannot set their own capture to pending",
  );
  const afterOwnSubmit = await c.client.from("captures").select("status").eq("id", captureId);
  check(afterOwnSubmit.data?.[0]?.status === "draft", "the capture is still a draft");

  // The API submits it; the admin client stands in for the API here.
  const toPending = await admin.from("captures").update({ status: "pending" }).eq("id", captureId);
  if (toPending.error) throw new Error(`Could not submit the capture: ${toPending.error.message}`);

  const lateEdit = await c.client
    .from("captures")
    .update({ note_text: "Changed after submit" })
    .eq("id", captureId)
    .select("id");
  check(!lateEdit.error && (lateEdit.data ?? []).length === 0, "C's edit after submit touches 0 rows");

  const lateMedia = await c.client.from("capture_media").insert({
    organization_id: orgA,
    capture_id: captureId,
    kind: "photo",
    storage_path: `${orgA}/${projectId}/${captureId}/late.png`,
  });
  check(lateMedia.error !== null, "C cannot add a media row after submit");

  const lateUploadPath = `${orgA}/${projectId}/${captureId}/late.png`;
  uploadedPaths.push(lateUploadPath);
  const lateUpload = await c.client.storage
    .from("captures")
    .upload(lateUploadPath, PNG_BYTES, { contentType: "image/png", upsert: false });
  check(lateUpload.error !== null, "C cannot upload a file after submit");

  console.log("\nCaptures 5 — signed out: no files at all");
  const anonFile = await anon.storage.from("captures").download(filePath);
  check(anonFile.error !== null, "signed-out download is refused");

  const anonUploadPath = `${orgA}/${projectId}/${captureId}/anon.png`;
  uploadedPaths.push(anonUploadPath);
  const anonUpload = await anon.storage
    .from("captures")
    .upload(anonUploadPath, PNG_BYTES, { contentType: "image/png", upsert: false });
  check(anonUpload.error !== null, "signed-out upload is refused");

  console.log("\nActivity — members read the feed; outsiders don't");
  // The browser never writes activity; the admin client stands in for the API.
  const act = await admin
    .from("activity")
    .insert({
      organization_id: orgA,
      project_id: projectId,
      actor_id: c.id,
      capture_id: captureId,
      type: "capture_submitted",
      summary: "Crew C sent an update",
    })
    .select("id")
    .single();
  if (act.error || !act.data) {
    throw new Error(`Could not write an activity row: ${act.error?.message}`);
  }
  const activityId = act.data.id as string;

  const aActivity = await a.client.from("activity").select("id").eq("id", activityId);
  check(!aActivity.error && aActivity.data?.length === 1, "A reads the activity row", aActivity.error?.message);
  const cActivity = await c.client.from("activity").select("id").eq("id", activityId);
  check(!cActivity.error && cActivity.data?.length === 1, "C reads the activity row", cActivity.error?.message);
  const bActivity = await b.client.from("activity").select("id").eq("id", activityId);
  check(
    !bActivity.error && (bActivity.data ?? []).length === 0,
    "B reads 0 activity rows",
    bActivity.error?.message ?? `got ${bActivity.data?.length} row(s)`,
  );
}

async function cleanUp() {
  console.log("\nCleaning up test data...");
  // Deleting the organizations cascades the table rows, but never the
  // storage objects — those go first, by hand.
  if (uploadedPaths.length > 0) {
    const del = await admin.storage.from("captures").remove(uploadedPaths);
    if (del.error) console.error(`  Could not delete test files: ${del.error.message}`);
  }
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
