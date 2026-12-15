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
  "ai_runs",
  "proposed_changes",
  "expenses",
  "client_updates",
  "client_links",
  "client_messages",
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
  const secondTaskId = aTasks.data?.[1]?.id as string;

  // Crew visibility follows assignment: C gets the first task here, the way
  // an owner would in the app, so the crew checks below see the project.
  // D stays unassigned on purpose. The Assignment group at the end covers
  // assigning, reassigning and unassigning in full.
  const firstAssign = await a.client.rpc("assign_task", {
    p_task_id: firstTaskId,
    p_assignee: c.id,
  });
  if (firstAssign.error) {
    throw new Error(`assign_task failed for A: ${firstAssign.error.message}`);
  }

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

  console.log("\nCheck 4 — assigned crew C can read but not create, delete or change");
  // C sees the job only because task 1 is assigned to them.
  const cRead = await c.client.from("projects").select("id").eq("id", projectId);
  check(!cRead.error && cRead.data?.length === 1, "C reads A's job", cRead.error?.message);

  // D has no assignment, so the same company membership shows them nothing.
  const dProjects = await d.client.from("projects").select("id").eq("organization_id", orgA);
  check(
    !dProjects.error && (dProjects.data ?? []).length === 0,
    "unassigned crew D reads 0 projects",
    dProjects.error?.message ?? `got ${dProjects.data?.length} row(s)`,
  );
  const dTasks = await d.client.from("tasks").select("id").eq("organization_id", orgA);
  check(
    !dTasks.error && (dTasks.data ?? []).length === 0,
    "unassigned crew D reads 0 tasks",
    dTasks.error?.message ?? `got ${dTasks.data?.length} row(s)`,
  );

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

  // Crew share the authenticated role's column grant on status, so RLS is
  // what must stop them: no error, but 0 rows.
  const cUpdate = await c.client
    .from("tasks")
    .update({ status: "done" })
    .eq("id", firstTaskId)
    .select("id");
  check(!cUpdate.error && (cUpdate.data ?? []).length === 0, "C's task update touches 0 rows");
  const taskAfter = await a.client.from("tasks").select("status").eq("id", firstTaskId);
  check(taskAfter.data?.[0]?.status === "todo", "the task status is unchanged");

  // Nothing in the app edits titles, so the update grant leaves the column
  // out entirely — this is refused for any role, not just filtered.
  const cTitle = await c.client
    .from("tasks")
    .update({ title: "Changed by crew" })
    .eq("id", firstTaskId)
    .select("id");
  check(cTitle.error !== null, "a title update is refused outright (column grant)");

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

  console.log("\nProcessing 1 — save_capture_results is atomic and repeatable");
  // Run the save twice with the same input: a retry must replace, never
  // double, the pending changes and the "ready" activity row.
  const saveChanges = [
    {
      tier: 2,
      type: "task_status",
      target_id: firstTaskId,
      before: { status: "todo" },
      after: { status: "done" },
      reason: "'tile is done'",
      flags: [],
    },
    {
      tier: 3,
      type: "client_update",
      target_id: null,
      before: null,
      after: { text: "The tile is finished.", photo_paths: [filePath] },
      reason: null,
      flags: ["contains_money"],
    },
  ];
  for (let run = 1; run <= 2; run++) {
    const saved = await admin.rpc("save_capture_results", {
      p_capture_id: captureId,
      p_transcript: "Bathroom tile is done",
      p_summary: "Tile finished in the bathroom.",
      p_activity_summary: "Crew C's update is ready for review",
      p_changes: saveChanges,
    });
    if (saved.error) {
      throw new Error(`save_capture_results failed (run ${run}): ${saved.error.message}`);
    }
  }

  const changeRows = await admin
    .from("proposed_changes")
    .select("id, status, flags")
    .eq("capture_id", captureId);
  check(
    !changeRows.error && changeRows.data?.length === 2,
    "running the save twice leaves one set of changes",
    changeRows.error?.message ?? `got ${changeRows.data?.length} row(s)`,
  );
  check(
    (changeRows.data ?? []).every((row) => row.status === "pending"),
    "the saved changes are pending",
  );
  const readyActivity = await admin
    .from("activity")
    .select("summary")
    .eq("capture_id", captureId)
    .eq("type", "capture_ready");
  check(
    !readyActivity.error && readyActivity.data?.length === 1,
    "and exactly one 'ready for review' activity row",
    readyActivity.error?.message ?? `got ${readyActivity.data?.length} row(s)`,
  );
  const capAfterSave = await admin
    .from("captures")
    .select("status, transcript, summary")
    .eq("id", captureId)
    .single();
  check(
    capAfterSave.data?.status === "ready" &&
      capAfterSave.data?.transcript === "Bathroom tile is done" &&
      capAfterSave.data?.summary === "Tile finished in the bathroom.",
    "the capture is ready, with transcript and summary saved",
    capAfterSave.error?.message ?? `got status ${capAfterSave.data?.status}`,
  );

  const cClaimCall = await c.client.rpc("claim_capture", { p_capture_id: captureId });
  check(cClaimCall.error !== null, "crew cannot call claim_capture");
  const cSaveCall = await c.client.rpc("save_capture_results", {
    p_capture_id: captureId,
    p_transcript: null,
    p_summary: "x",
    p_activity_summary: "x",
    p_changes: [],
  });
  check(cSaveCall.error !== null, "crew cannot call save_capture_results");

  console.log("\nProcessing 2 — crew never see AI runs, proposed changes or expenses");
  const aiRunIns = await admin.from("ai_runs").insert({
    organization_id: orgA,
    capture_id: captureId,
    kind: "organize",
    model: "test-model",
    input_tokens: 1000,
    output_tokens: 200,
    cost_usd: 0.004,
  });
  if (aiRunIns.error) throw new Error(`Could not write an ai_runs row: ${aiRunIns.error.message}`);
  const expenseIns = await admin.from("expenses").insert({
    organization_id: orgA,
    project_id: projectId,
    capture_id: captureId,
    supplier: "Home Depot",
    amount_cents: 42800,
    spent_on: "2026-12-01",
  });
  if (expenseIns.error) throw new Error(`Could not write an expense row: ${expenseIns.error.message}`);

  for (const table of ["ai_runs", "proposed_changes", "expenses"] as const) {
    const aRead = await a.client.from(table).select("id").eq("organization_id", orgA);
    check(
      !aRead.error && (aRead.data ?? []).length >= 1,
      `owner A reads A's ${table}`,
      aRead.error?.message ?? `got ${aRead.data?.length} row(s)`,
    );
    for (const [label, user] of [
      ["crew C", c],
      ["crew D", d],
      ["owner B", b],
    ] as const) {
      const res = await user.client.from(table).select("id").eq("organization_id", orgA);
      check(
        !res.error && (res.data ?? []).length === 0,
        `${label} reads 0 rows from ${table}`,
        res.error?.message ?? `got ${res.data?.length} row(s)`,
      );
    }
  }

  const cExpenseIns = await c.client.from("expenses").insert({
    organization_id: orgA,
    project_id: projectId,
    amount_cents: 1,
  });
  check(cExpenseIns.error !== null, "crew C cannot insert an expense");
  const cDecide = await c.client
    .from("proposed_changes")
    .update({ status: "accepted" })
    .eq("capture_id", captureId)
    .select("id");
  check(
    cDecide.error !== null || (cDecide.data ?? []).length === 0,
    "crew C cannot decide a proposed change",
  );

  console.log("\nProcessing 3 — claim_capture follows the retry rules");
  const minutesAgo = (minutes: number) =>
    new Date(Date.now() - minutes * 60_000).toISOString();
  const captureInState = async (
    status: string,
    attempts: number,
    startedMinutesAgo: number | null,
  ): Promise<string> => {
    const ins = await admin
      .from("captures")
      .insert({
        organization_id: orgA,
        project_id: projectId,
        author_id: c.id,
        note_text: "claim-rule test",
        status,
        attempts,
        processing_started_at:
          startedMinutesAgo === null ? null : minutesAgo(startedMinutesAgo),
        submitted_at: minutesAgo(30),
        idempotency_key: crypto.randomUUID(),
      })
      .select("id")
      .single();
    if (ins.error || !ins.data) {
      throw new Error(`Could not seed a ${status} capture: ${ins.error?.message}`);
    }
    return ins.data.id as string;
  };
  const claims = async (id: string): Promise<boolean> => {
    const res = await admin.rpc("claim_capture", { p_capture_id: id });
    if (res.error) throw new Error(`claim_capture failed: ${res.error.message}`);
    return Array.isArray(res.data) && res.data.length === 1;
  };

  check(await claims(await captureInState("pending", 0, null)), "claims a pending capture");
  check(
    !(await claims(await captureInState("failed", 3, 10))),
    "refuses a failed capture at 3 attempts",
  );
  check(
    !(await claims(await captureInState("failed", 2, 1))),
    "refuses a failed capture younger than 2 minutes",
  );
  check(
    await claims(await captureInState("failed", 2, 10)),
    "claims a failed capture after the 2-minute backoff",
  );
  check(
    await claims(await captureInState("processing", 2, 10)),
    "reclaims a capture stuck in processing for 10 minutes",
  );
  check(
    !(await claims(await captureInState("processing", 5, 10))),
    "refuses a stuck capture at 5 attempts",
  );
  check(
    !(await claims(await captureInState("processing", 1, 1))),
    "leaves a freshly claimed capture alone",
  );

  const countedId = await captureInState("pending", 2, null);
  const counted = await admin.rpc("claim_capture", { p_capture_id: countedId });
  const countedRow = (counted.data as { status: string; attempts: number }[] | null)?.[0];
  check(
    countedRow?.status === "processing" && countedRow?.attempts === 3,
    "a claim sets processing and counts the attempt",
    `got ${countedRow?.status} / ${countedRow?.attempts}`,
  );

  console.log("\nReview 0 — seeding the review scenario");
  // Processing 1 left two pending changes on captureId: a tier-2 task_status
  // (firstTaskId todo -> done) and a tier-3 client_update with the photo.
  // Add a receipt media row and three more changes, so the capture carries
  // the full review spread: two tier-2s, an expense and two client drafts.
  const existingChanges = await admin
    .from("proposed_changes")
    .select("id, type")
    .eq("capture_id", captureId);
  const pcTaskStatus = existingChanges.data?.find((r) => r.type === "task_status")?.id as string;
  const pcClientUpdate1 = existingChanges.data?.find((r) => r.type === "client_update")?.id as string;
  if (!pcTaskStatus || !pcClientUpdate1) {
    throw new Error("Processing 1 did not leave the expected pending changes");
  }

  // A receipt row in the database is enough: the publish guard checks
  // capture_media, not storage, so no file upload is needed.
  const receiptPath = `${orgA}/${projectId}/${captureId}/receipt.png`;
  const receiptIns = await admin.from("capture_media").insert({
    organization_id: orgA,
    capture_id: captureId,
    kind: "receipt",
    storage_path: receiptPath,
    mime_type: "image/png",
  });
  if (receiptIns.error) throw new Error(`Could not seed the receipt row: ${receiptIns.error.message}`);

  const seeded = await admin
    .from("proposed_changes")
    .insert([
      {
        organization_id: orgA,
        project_id: projectId,
        capture_id: captureId,
        tier: 2,
        type: "new_task",
        after: { title: "Order flashing", due_date: null },
        reason: "'need flashing'",
        status: "pending",
      },
      {
        organization_id: orgA,
        project_id: projectId,
        capture_id: captureId,
        tier: 4,
        type: "expense",
        after: { supplier: "Home Depot", amount_cents: 42800, currency: "USD", spent_on: "2026-12-01" },
        reason: "receipt",
        status: "pending",
      },
      {
        organization_id: orgA,
        project_id: projectId,
        capture_id: captureId,
        tier: 3,
        type: "client_update",
        after: { text: "Second draft", photo_paths: [] },
        status: "pending",
      },
    ])
    .select("id, type");
  if (seeded.error) throw new Error(`Could not seed review changes: ${seeded.error.message}`);
  const pcNewTask = seeded.data.find((r) => r.type === "new_task")?.id as string;
  const pcExpense = seeded.data.find((r) => r.type === "expense")?.id as string;
  const pcClientUpdate2 = seeded.data.find((r) => r.type === "client_update")?.id as string;

  // Processing 2 already inserted one expense; count changes against this.
  const expenseBaseline =
    (await admin.from("expenses").select("id").eq("project_id", projectId)).data?.length ?? 0;
  const expenseDelta = async () =>
    ((await admin.from("expenses").select("id").eq("project_id", projectId)).data?.length ?? 0) -
    expenseBaseline;
  const changeStatus = async (id: string) =>
    (await admin.from("proposed_changes").select("status").eq("id", id).single()).data?.status;

  console.log("\nReview 1 — crew and company B can't call the decision functions");
  for (const [label, user] of [
    ["crew C", c],
    ["owner B", b],
  ] as const) {
    const dec = await user.client.rpc("decide_change", {
      p_change_id: pcTaskStatus,
      p_accept: true,
    });
    check(dec.error !== null, `${label} cannot decide a change`);
    const all = await user.client.rpc("accept_all_tier2", { p_capture_id: captureId });
    check(all.error !== null, `${label} cannot accept all`);
    const pub = await user.client.rpc("publish_client_update", {
      p_change_id: pcClientUpdate1,
      p_body: "hi",
      p_photo_paths: [],
    });
    check(pub.error !== null, `${label} cannot publish`);
  }
  const ghost = await a.client.rpc("decide_change", {
    p_change_id: crypto.randomUUID(),
    p_accept: true,
  });
  check(ghost.error !== null, "a change id that doesn't exist is refused");

  const afterReview1 = await admin
    .from("proposed_changes")
    .select("status")
    .eq("capture_id", captureId);
  check(
    afterReview1.data?.length === 5 && afterReview1.data.every((r) => r.status === "pending"),
    "all five changes are still pending",
    `got ${JSON.stringify(afterReview1.data)}`,
  );
  const taskUntouched = await admin.from("tasks").select("status").eq("id", firstTaskId).single();
  check(taskUntouched.data?.status === "todo", "the task is still todo");
  check((await expenseDelta()) === 0, "no expense row appeared");
  const noUpdates = await admin.from("client_updates").select("id").eq("organization_id", orgA);
  check((noUpdates.data ?? []).length === 0, "no client update was published");

  console.log("\nReview 2 — publish guards hold before anything is decided");
  const acceptViaDecide = await a.client.rpc("decide_change", {
    p_change_id: pcClientUpdate1,
    p_accept: true,
  });
  check(acceptViaDecide.error !== null, "decide_change cannot accept a client update");
  const withReceipt = await a.client.rpc("publish_client_update", {
    p_change_id: pcClientUpdate1,
    p_body: "Tile is done.",
    p_photo_paths: [filePath, receiptPath],
  });
  check(withReceipt.error !== null, "publishing with the receipt's path is refused");
  const withGhostPath = await a.client.rpc("publish_client_update", {
    p_change_id: pcClientUpdate1,
    p_body: "Tile is done.",
    p_photo_paths: [`${orgA}/${projectId}/${captureId}/nope.png`],
  });
  check(withGhostPath.error !== null, "publishing with an unknown path is refused");
  const blankBody = await a.client.rpc("publish_client_update", {
    p_change_id: pcClientUpdate1,
    p_body: "   ",
    p_photo_paths: [],
  });
  check(blankBody.error !== null, "publishing an empty body is refused");
  const moneyBody = await a.client.rpc("publish_client_update", {
    p_change_id: pcClientUpdate1,
    p_body: "We spent $450 on tile.",
    p_photo_paths: [filePath],
  });
  check(moneyBody.error !== null, "a body that mentions money is refused without confirmation");
  check(
    (await changeStatus(pcClientUpdate1)) === "pending",
    "the client update is still pending after the refused attempts",
  );

  console.log("\nReview 3 — accept all applies exactly the tier-2 changes");
  const acceptAll = await a.client.rpc("accept_all_tier2", { p_capture_id: captureId });
  check(acceptAll.error === null, "owner A accepts all tier-2 changes", acceptAll.error?.message);
  const taskDone = await admin.from("tasks").select("status").eq("id", firstTaskId).single();
  check(taskDone.data?.status === "done", "the task is done");
  const newTaskRow = await admin
    .from("tasks")
    .select("id, position")
    .eq("project_id", projectId)
    .eq("title", "Order flashing")
    .maybeSingle();
  check(
    newTaskRow.data?.position === 4,
    "the new task was added at the end of the list",
    `got position ${newTaskRow.data?.position}`,
  );
  const tier2Decided = await admin
    .from("proposed_changes")
    .select("status, decided_by")
    .in("id", [pcTaskStatus, pcNewTask]);
  check(
    tier2Decided.data?.length === 2 &&
      tier2Decided.data.every((r) => r.status === "accepted" && r.decided_by === a.id),
    "both tier-2 changes are accepted by owner A",
  );
  check((await expenseDelta()) === 0, "accept all never touches expenses");
  check(
    (await changeStatus(pcClientUpdate1)) === "pending" &&
      (await changeStatus(pcClientUpdate2)) === "pending",
    "accept all never touches client updates",
  );
  const batchActivity = await admin
    .from("activity")
    .select("summary")
    .eq("capture_id", captureId)
    .eq("type", "changes_accepted");
  check(
    batchActivity.data?.length === 1 && batchActivity.data[0].summary === "Owner A accepted 2 changes",
    "one activity row for the whole batch",
    `got ${JSON.stringify(batchActivity.data)}`,
  );
  const acceptAllAgain = await a.client.rpc("accept_all_tier2", { p_capture_id: captureId });
  check(acceptAllAgain.error !== null, "a second accept-all has nothing left to accept");

  console.log("\nReview 4 — the expense is confirmed one at a time, with edits");
  const decideExpense = await a.client.rpc("decide_change", {
    p_change_id: pcExpense,
    p_accept: true,
    p_after: { supplier: "Home Depot", amount_cents: 45000, currency: "USD", spent_on: "2026-12-01" },
  });
  check(decideExpense.error === null, "owner A confirms the expense with an edited amount", decideExpense.error?.message);
  const expenseRows = await admin
    .from("expenses")
    .select("amount_cents, created_by")
    .eq("project_id", projectId)
    .eq("amount_cents", 45000);
  check(
    expenseRows.data?.length === 1 && expenseRows.data[0].created_by === a.id,
    "the expense row carries the edited amount, created by owner A",
  );
  check((await expenseDelta()) === 1, "exactly one expense row was added");
  const expenseChange = await admin.from("proposed_changes").select("after").eq("id", pcExpense).single();
  check(
    (expenseChange.data?.after as { amount_cents?: number } | null)?.amount_cents === 45000,
    "the edits are stored back on the change",
  );
  const decidedActivity = await admin
    .from("activity")
    .select("summary")
    .eq("capture_id", captureId)
    .eq("type", "change_decided");
  check(
    decidedActivity.data?.length === 1 &&
      decidedActivity.data[0].summary === "Owner A confirmed an expense",
    "the activity line names no amount and no supplier",
    `got ${JSON.stringify(decidedActivity.data)}`,
  );
  const decideTwice = await a.client.rpc("decide_change", { p_change_id: pcExpense, p_accept: false });
  check(decideTwice.error !== null, "a decided change can't be decided again");
  check((await changeStatus(pcExpense)) === "accepted", "its status didn't move");
  check((await expenseDelta()) === 1, "and no second expense row appeared");

  console.log("\nReview 5 — publishing goes through once the money is confirmed");
  const published = await a.client.rpc("publish_client_update", {
    p_change_id: pcClientUpdate1,
    p_body: "We spent $450 on tile.",
    p_photo_paths: [filePath],
    p_confirm_money: true,
  });
  check(published.error === null, "owner A publishes with the money confirmed", published.error?.message);
  const updateRows = await admin
    .from("client_updates")
    .select("body, photo_paths, published_by")
    .eq("organization_id", orgA);
  check(
    updateRows.data?.length === 1 &&
      updateRows.data[0].published_by === a.id &&
      JSON.stringify(updateRows.data[0].photo_paths) === JSON.stringify([filePath]),
    "the client update row holds the body, the photo and the publisher",
  );
  check((await changeStatus(pcClientUpdate1)) === "accepted", "the draft's change is accepted");
  const publishActivity = await admin
    .from("activity")
    .select("summary, visibility")
    .eq("capture_id", captureId)
    .eq("type", "client_update_published");
  check(
    publishActivity.data?.length === 1 &&
      publishActivity.data[0].visibility === "client" &&
      publishActivity.data[0].summary === "Owner A published a client update",
    "one client-visible activity row, with no client text in it",
    `got ${JSON.stringify(publishActivity.data)}`,
  );
  const publishTwice = await a.client.rpc("publish_client_update", {
    p_change_id: pcClientUpdate1,
    p_body: "again",
    p_photo_paths: [],
  });
  check(publishTwice.error !== null, "publishing the same draft twice is refused");

  console.log('\nReview 6 — "Don\'t send" rejects the second draft');
  const dontSend = await a.client.rpc("decide_change", {
    p_change_id: pcClientUpdate2,
    p_accept: false,
  });
  check(dontSend.error === null, "rejecting a client update works", dontSend.error?.message);
  check((await changeStatus(pcClientUpdate2)) === "rejected", "it is rejected");

  console.log("\nReview 7 — client updates and activity from the crew's side");
  const aReadsUpdates = await a.client.from("client_updates").select("id").eq("organization_id", orgA);
  check(aReadsUpdates.data?.length === 1, "owner A reads the client update", aReadsUpdates.error?.message);
  for (const [label, user] of [
    ["crew C", c],
    ["crew D", d],
    ["owner B", b],
  ] as const) {
    const res = await user.client.from("client_updates").select("id").eq("organization_id", orgA);
    check(
      !res.error && (res.data ?? []).length === 0,
      `${label} reads 0 rows from client_updates`,
      res.error?.message ?? `got ${res.data?.length} row(s)`,
    );
  }
  const crewUpdateIns = await c.client.from("client_updates").insert({
    organization_id: orgA,
    project_id: projectId,
    body: "sneaky",
  });
  check(crewUpdateIns.error !== null, "crew C cannot insert a client update");
  const crewFeed = await c.client.from("activity").select("summary").eq("project_id", projectId);
  check(
    !crewFeed.error && (crewFeed.data ?? []).length >= 3,
    "crew C reads the team activity feed",
    crewFeed.error?.message,
  );
  const leaked = (crewFeed.data ?? []).some(
    (r) =>
      r.summary.includes("450") ||
      r.summary.includes("Home Depot") ||
      r.summary.includes("We spent"),
  );
  check(!leaked, "no activity summary leaks amounts, suppliers or client text");

  console.log("\nReview 7b — direct writes are refused even for the owner");
  const directDecide = await a.client
    .from("proposed_changes")
    .update({ status: "accepted", decided_by: a.id, decided_at: new Date().toISOString() })
    .eq("id", pcClientUpdate2)
    .select("id");
  check(
    directDecide.error !== null,
    "the owner's direct update of a change is refused by the guard trigger",
  );
  check((await changeStatus(pcClientUpdate2)) === "rejected", "the rejected change didn't move");
  const directPublish = await a.client.from("client_updates").insert({
    organization_id: orgA,
    project_id: projectId,
    capture_id: captureId,
    body: "straight to the table",
    published_by: a.id,
  });
  check(
    directPublish.error !== null,
    "the owner's direct client update insert is refused by the guard trigger",
  );

  console.log("\nReview 8 — final tally: 3 of the 4 core changes applied");
  const census = await admin
    .from("proposed_changes")
    .select("id, status")
    .eq("capture_id", captureId);
  const statusOf = (id: string) => census.data?.find((r) => r.id === id)?.status;
  check(
    statusOf(pcTaskStatus) === "accepted" &&
      statusOf(pcNewTask) === "accepted" &&
      statusOf(pcExpense) === "accepted" &&
      statusOf(pcClientUpdate1) === "accepted" &&
      statusOf(pcClientUpdate2) === "rejected",
    "the five changes ended in the right states",
    `got ${JSON.stringify(census.data)}`,
  );
  check((await expenseDelta()) === 1, "exactly the confirmed expense applied");

  console.log("\nClient link — owner/office only, and the token stays database-made");
  // Owner A creates the job's link. The insert names no token: the column
  // grant hides it on insert and the database default generates it.
  const linkIns = await a.client
    .from("client_links")
    .insert({ organization_id: orgA, project_id: projectId })
    .select("id, token")
    .single();
  check(
    linkIns.error === null && linkIns.data.token.length === 64,
    "owner A creates a client link and reads its token back",
    linkIns.error?.message,
  );

  // A homeowner reply, written the way the API writes it: with the secret
  // key. The browser has no insert grant at all.
  const msgSeed = await admin.from("client_messages").insert({
    organization_id: orgA,
    project_id: projectId,
    body: "Looks great so far!",
  });
  if (msgSeed.error) throw new Error(`could not seed a client message: ${msgSeed.error.message}`);

  for (const [label, user] of [
    ["crew C", c],
    ["crew D", d],
    ["owner B", b],
  ] as const) {
    for (const table of ["client_links", "client_messages"] as const) {
      const res = await user.client.from(table).select("id").eq("organization_id", orgA);
      check(
        !res.error && (res.data ?? []).length === 0,
        `${label} reads 0 rows from ${table}`,
        res.error?.message ?? `got ${res.data?.length} row(s)`,
      );
    }
  }

  const crewLinkIns = await c.client
    .from("client_links")
    .insert({ organization_id: orgA, project_id: projectId });
  check(crewLinkIns.error !== null, "crew C cannot create a client link");
  const bLinkIns = await b.client
    .from("client_links")
    .insert({ organization_id: orgA, project_id: projectId });
  check(bLinkIns.error !== null, "owner B cannot create a link for A's job");
  const crewMsgIns = await c.client.from("client_messages").insert({
    organization_id: orgA,
    project_id: projectId,
    body: "crew pretending to be the client",
  });
  check(crewMsgIns.error !== null, "crew C cannot insert a client message");

  // Crew share the authenticated role's column grants, so RLS is what must
  // stop them: the update may not error, but it must touch 0 rows.
  const crewMarksRead = await c.client
    .from("client_messages")
    .update({ read_at: new Date().toISOString() })
    .eq("organization_id", orgA)
    .select("id");
  check(
    crewMarksRead.error !== null || (crewMarksRead.data ?? []).length === 0,
    "crew C cannot mark client messages read",
  );
  const ownerPicksToken = await a.client
    .from("client_links")
    .update({ token: "a".repeat(64) })
    .eq("organization_id", orgA)
    .select("id");
  check(
    ownerPicksToken.error !== null,
    "even the owner cannot rewrite a link's token (column grant)",
  );

  const ownerMarksRead = await a.client
    .from("client_messages")
    .update({ read_at: new Date().toISOString() })
    .eq("organization_id", orgA)
    .is("read_at", null)
    .select("id");
  check(
    ownerMarksRead.error === null && (ownerMarksRead.data ?? []).length === 1,
    "owner A marks the client message read",
    ownerMarksRead.error?.message,
  );
  const ownerRevokes = await a.client
    .from("client_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("organization_id", orgA)
    .is("revoked_at", null)
    .select("id");
  check(
    ownerRevokes.error === null && (ownerRevokes.data ?? []).length === 1,
    "owner A revokes the link (Reset link, step one)",
    ownerRevokes.error?.message,
  );

  console.log("\nSeen 1 — deciding the last pending change marks the capture reviewed");
  // Review 6 decided captureId's last pending change, so the decision
  // functions should have taken it out of the inbox, attributed to owner A.
  const reviewedByDecision = await admin
    .from("captures")
    .select("reviewed_at, reviewed_by")
    .eq("id", captureId)
    .single();
  check(
    reviewedByDecision.data?.reviewed_at !== null &&
      reviewedByDecision.data?.reviewed_by === a.id,
    "the fully decided capture is reviewed, by owner A",
    reviewedByDecision.error?.message ??
      `got ${JSON.stringify(reviewedByDecision.data)}`,
  );

  console.log("\nSeen 2 — a capture with 0 changes reaches the inbox and is marked by hand");
  // The capture that started all this: an update that produced no proposed
  // changes, only a summary and a heads-up. It must land in the inbox
  // (ready, unreviewed) rather than disappear.
  const quietIns = await admin
    .from("captures")
    .insert({
      organization_id: orgA,
      project_id: projectId,
      author_id: c.id,
      note_text: "Tile overestimated the cost. The project has fallen behind.",
      status: "pending",
      submitted_at: new Date().toISOString(),
      idempotency_key: crypto.randomUUID(),
    })
    .select("id")
    .single();
  if (quietIns.error || !quietIns.data) {
    throw new Error(`Could not seed the 0-change capture: ${quietIns.error?.message}`);
  }
  const quietId = quietIns.data.id as string;
  const quietSave = await admin.rpc("save_capture_results", {
    p_capture_id: quietId,
    p_transcript: null,
    p_summary: "Tile cost more than estimated; the project is behind.",
    p_activity_summary: "Crew C's update is ready for review",
    p_changes: [],
    p_attention: "Tile ran over its estimate and the project has fallen behind.",
  });
  if (quietSave.error) {
    throw new Error(`save_capture_results failed for the 0-change capture: ${quietSave.error.message}`);
  }
  const quietRow = await admin
    .from("captures")
    .select("status, attention, reviewed_at")
    .eq("id", quietId)
    .single();
  check(
    quietRow.data?.status === "ready" &&
      quietRow.data?.attention !== null &&
      quietRow.data?.reviewed_at === null,
    "the 0-change capture is ready, unreviewed, with its heads-up stored",
    quietRow.error?.message ?? `got ${JSON.stringify(quietRow.data)}`,
  );

  for (const [label, user] of [
    ["crew C", c],
    ["owner B", b],
  ] as const) {
    const seen = await user.client.rpc("mark_capture_seen", {
      p_capture_id: quietId,
    });
    check(seen.error !== null, `${label} cannot mark the capture seen`);
  }
  // Crew C wrote the capture, so this proves the refusal comes from the role
  // check, not from the row being invisible.
  const stillUnreviewed = await admin
    .from("captures")
    .select("reviewed_at")
    .eq("id", quietId)
    .single();
  check(
    stillUnreviewed.data?.reviewed_at === null,
    "the capture is still unreviewed after the refused calls",
  );

  console.log("\nSeen 3 — the review marks only move through the functions");
  const directSeen = await a.client
    .from("captures")
    .update({ reviewed_at: new Date().toISOString() })
    .eq("id", quietId)
    .select("id");
  check(
    directSeen.error !== null,
    "the owner's direct reviewed_at update is refused by the guard trigger",
  );
  const directAttention = await a.client
    .from("captures")
    .update({ attention: "spoofed" })
    .eq("id", quietId)
    .select("id");
  check(
    directAttention.error !== null,
    "the owner cannot write attention at all (column grant)",
  );

  // A draft is the one capture its author may still edit directly — but not
  // its review marks.
  const draftIns = await c.client
    .from("captures")
    .insert({
      organization_id: orgA,
      project_id: projectId,
      author_id: c.id,
      note_text: "draft for the seen checks",
      idempotency_key: crypto.randomUUID(),
    })
    .select("id")
    .single();
  if (draftIns.error || !draftIns.data) {
    throw new Error(`Could not create C's draft: ${draftIns.error?.message}`);
  }
  const seenDraftId = draftIns.data.id as string;
  const crewMarksOwnDraft = await c.client
    .from("captures")
    .update({ reviewed_at: new Date().toISOString() })
    .eq("id", seenDraftId)
    .select("id");
  check(
    crewMarksOwnDraft.error !== null,
    "crew C cannot set reviewed_at on their own draft",
  );

  console.log("\nSeen 4 — owner A marks the 0-change capture seen");
  const ownerSeen = await a.client.rpc("mark_capture_seen", {
    p_capture_id: quietId,
  });
  check(ownerSeen.error === null, "owner A marks the capture seen", ownerSeen.error?.message);
  const afterSeen = await admin
    .from("captures")
    .select("reviewed_at, reviewed_by")
    .eq("id", quietId)
    .single();
  check(
    afterSeen.data?.reviewed_at !== null && afterSeen.data?.reviewed_by === a.id,
    "the capture records when and by whom it was seen",
    afterSeen.error?.message ?? `got ${JSON.stringify(afterSeen.data)}`,
  );
  const seenDraft = await a.client.rpc("mark_capture_seen", {
    p_capture_id: seenDraftId,
  });
  check(seenDraft.error !== null, "a draft cannot be marked seen (not ready)");

  console.log("\nAssignment 1 — crew see exactly their assigned work");
  // By now A's job holds four tasks: the three originals plus "Order
  // flashing" from Review 3. C still holds only task 1.
  const cTasks = await c.client.from("tasks").select("id").eq("project_id", projectId);
  check(
    !cTasks.error && cTasks.data?.length === 1 && cTasks.data[0].id === firstTaskId,
    "C sees only the one task assigned to them",
    cTasks.error?.message ?? `got ${cTasks.data?.length} row(s)`,
  );
  const aAllTasks = await a.client.from("tasks").select("id").eq("project_id", projectId);
  check(
    !aAllTasks.error && aAllTasks.data?.length === 4,
    "owner A sees all four tasks",
    aAllTasks.error?.message ?? `got ${aAllTasks.data?.length} row(s)`,
  );
  const dActivity = await d.client.from("activity").select("id").eq("organization_id", orgA);
  check(
    !dActivity.error && (dActivity.data ?? []).length === 0,
    "unassigned crew D reads 0 activity rows",
    dActivity.error?.message ?? `got ${dActivity.data?.length} row(s)`,
  );
  const dCaptureIns = await d.client.from("captures").insert({
    organization_id: orgA,
    project_id: projectId,
    author_id: d.id,
    idempotency_key: crypto.randomUUID(),
  });
  check(
    dCaptureIns.error !== null,
    "D cannot create a capture on a project with none of their work",
  );

  console.log("\nAssignment 2 — only owner and office move assignments");
  const cReassign = await c.client.rpc("assign_task", {
    p_task_id: firstTaskId,
    p_assignee: d.id,
  });
  check(cReassign.error !== null, "crew C cannot call assign_task");
  // The assignee_id column grant exists for assign_task's sake; for crew the
  // RLS update policy still filters them to 0 rows before the guard fires.
  const cDirectAssign = await c.client
    .from("tasks")
    .update({ assignee_id: d.id })
    .eq("id", firstTaskId)
    .select("id");
  check(
    !cDirectAssign.error && (cDirectAssign.data ?? []).length === 0,
    "C's direct assignee_id update touches 0 rows",
  );
  const aDirectAssign = await a.client
    .from("tasks")
    .update({ assignee_id: d.id })
    .eq("id", firstTaskId)
    .select("id");
  check(
    aDirectAssign.error !== null,
    "the owner's direct assignee_id update is refused by the guard trigger",
  );
  const bAssign = await b.client.rpc("assign_task", {
    p_task_id: firstTaskId,
    p_assignee: b.id,
  });
  check(bAssign.error !== null, "owner B cannot assign A's task");
  const outsider = await a.client.rpc("assign_task", {
    p_task_id: firstTaskId,
    p_assignee: b.id,
  });
  check(outsider.error !== null, "assigning to someone outside the company is refused");
  const stillC = await admin.from("tasks").select("assignee_id").eq("id", firstTaskId).single();
  check(stillC.data?.assignee_id === c.id, "task 1 is still C's after the refused calls");

  console.log("\nAssignment 3 — assigning shows a project; unassigning hides it");
  const assignD = await a.client.rpc("assign_task", {
    p_task_id: secondTaskId,
    p_assignee: d.id,
  });
  check(assignD.error === null, "owner A assigns task 2 to D", assignD.error?.message);
  const dSeesProject = await d.client.from("projects").select("id").eq("id", projectId);
  check(
    !dSeesProject.error && dSeesProject.data?.length === 1,
    "D now sees the project",
    dSeesProject.error?.message,
  );
  const dSeesTask = await d.client.from("tasks").select("id").eq("project_id", projectId);
  check(
    !dSeesTask.error && dSeesTask.data?.length === 1 && dSeesTask.data[0].id === secondTaskId,
    "D sees only their own task, not C's",
    dSeesTask.error?.message ?? `got ${dSeesTask.data?.length} row(s)`,
  );
  // Unassigning: p_assignee stays out of the call, so the function's null
  // default does the clearing — the same shape the web app sends.
  const unassignD = await a.client.rpc("assign_task", { p_task_id: secondTaskId });
  check(unassignD.error === null, "owner A unassigns D", unassignD.error?.message);
  const dHidden = await d.client.from("projects").select("id").eq("id", projectId);
  check(
    !dHidden.error && (dHidden.data ?? []).length === 0,
    "the project is hidden from D again",
    dHidden.error?.message ?? `got ${dHidden.data?.length} row(s)`,
  );
  const assignActivity = await admin
    .from("activity")
    .select("summary")
    .eq("project_id", projectId)
    .eq("type", "task_assigned");
  check(
    (assignActivity.data ?? []).some((r) => r.summary === "Owner A assigned a task") &&
      (assignActivity.data ?? []).some((r) => r.summary === "Owner A unassigned a task") &&
      (assignActivity.data ?? []).every((r) => !r.summary.includes(TASK_TITLES[1])),
    "assignment activity names the actor, never the task",
    `got ${JSON.stringify(assignActivity.data)}`,
  );

  console.log("\nAssignment 4 — owner/office lost nothing under the new rules");
  const adminActivity = await admin.from("activity").select("id").eq("organization_id", orgA);
  const ownerActivity = await a.client.from("activity").select("id").eq("organization_id", orgA);
  check(
    !ownerActivity.error &&
      (adminActivity.data ?? []).length > 0 &&
      ownerActivity.data?.length === adminActivity.data?.length,
    "owner A reads every activity row the service role sees",
    ownerActivity.error?.message ??
      `owner got ${ownerActivity.data?.length}, service role ${adminActivity.data?.length}`,
  );

  console.log("\nAssignment 5 — unassigning C closes the door behind them");
  const unassignC = await a.client.rpc("assign_task", { p_task_id: firstTaskId });
  check(unassignC.error === null, "owner A unassigns C", unassignC.error?.message);
  const cNoProjects = await c.client.from("projects").select("id").eq("organization_id", orgA);
  check(
    !cNoProjects.error && (cNoProjects.data ?? []).length === 0,
    "C reads 0 projects after unassignment",
    cNoProjects.error?.message ?? `got ${cNoProjects.data?.length} row(s)`,
  );
  const cNoTasks = await c.client.from("tasks").select("id").eq("organization_id", orgA);
  check(
    !cNoTasks.error && (cNoTasks.data ?? []).length === 0,
    "C reads 0 tasks after unassignment",
    cNoTasks.error?.message ?? `got ${cNoTasks.data?.length} row(s)`,
  );
  const cNoActivity = await c.client.from("activity").select("id").eq("organization_id", orgA);
  check(
    !cNoActivity.error && (cNoActivity.data ?? []).length === 0,
    "C reads 0 activity rows after unassignment",
    cNoActivity.error?.message ?? `got ${cNoActivity.data?.length} row(s)`,
  );
  const cNoCapture = await c.client.from("captures").insert({
    organization_id: orgA,
    project_id: projectId,
    author_id: c.id,
    idempotency_key: crypto.randomUUID(),
  });
  check(
    cNoCapture.error !== null,
    "C cannot create a capture on the project after unassignment",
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
