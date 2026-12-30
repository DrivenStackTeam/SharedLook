// Seeds one believable demo project — "Lakeview Kitchen – walk-in cooler"
// for Harbor Grill — into the given user's first active workspace: five
// equipment lines with internal prices, the four stages copied from the
// global templates, and four field participants whose emails are the user's
// own with +maria / +tom / +sam / +kevin, so everything sent later lands in
// one inbox.
//
// Safety: refuses to run against any Supabase project but
// SharedLook-Foodservice (jmpdioazylegaqdzjapn), and running it twice never
// creates a second project.
//
// Usage, from the repo root: npm run demo:seed -- --email you@example.com

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@sharedlook/shared";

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

// Hard-coded on purpose: this script writes demo data with the secret key and
// must never touch another project, whatever the .env says.
const ALLOWED_PROJECT_REF = "jmpdioazylegaqdzjapn";
if (!new URL(SUPABASE_URL).host.startsWith(`${ALLOWED_PROJECT_REF}.`)) {
  console.error(
    `SUPABASE_URL points at ${new URL(SUPABASE_URL).host}, but demo:seed only ` +
      `runs against ${ALLOWED_PROJECT_REF}. Nothing was changed.`,
  );
  process.exit(1);
}

const emailFlag = process.argv.indexOf("--email");
const email = emailFlag === -1 ? undefined : process.argv[emailFlag + 1];
if (!email || !email.includes("@")) {
  console.error("Usage: npm run demo:seed -- --email <your account email>");
  process.exit(1);
}
const normalizedEmail = email.trim().toLowerCase();

const PROJECT_NAME = "Lakeview Kitchen – walk-in cooler";

const admin = createClient<Database>(SUPABASE_URL, SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function findUserId(): Promise<string> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) fail(`Could not list users: ${error.message}`);
    const match = data.users.find((u) => u.email?.toLowerCase() === normalizedEmail);
    if (match) return match.id;
    if (data.users.length < 200) break;
  }
  return fail(`No account found for ${normalizedEmail}.`);
}

const [localPart, domain] = normalizedEmail.split("@");
const plusEmail = (tag: string) => `${localPart}+${tag}@${domain}`;

async function main() {
  const userId = await findUserId();

  const { data: memberships, error: memErr } = await admin
    .from("memberships")
    .select("workspace_id, created_at, workspaces(id, name, status)")
    .eq("user_id", userId)
    .order("created_at");
  if (memErr) fail(`Could not read memberships: ${memErr.message}`);

  const active = (memberships ?? []).find((m) => m.workspaces?.status === "active");
  if (!active || !active.workspaces) {
    return fail(`${normalizedEmail} has no active workspace to seed into.`);
  }
  const wsId = active.workspaces.id;
  console.log(`Workspace: ${active.workspaces.name} (${wsId})`);

  const { data: existing, error: existErr } = await admin
    .from("projects")
    .select("id")
    .eq("workspace_id", wsId)
    .eq("name", PROJECT_NAME)
    .maybeSingle();
  if (existErr) fail(`Could not check for the demo project: ${existErr.message}`);
  if (existing) {
    console.log(`Already seeded: "${PROJECT_NAME}" exists (${existing.id}). Nothing changed.`);
    return;
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("user_id", userId)
    .maybeSingle();
  const actorName = profile?.full_name?.trim() || normalizedEmail;

  // Timeline rows this script writes directly mirror the RPC templates.
  async function logTimeline(row: {
    type: string;
    summary: string;
    stage_id?: string;
    checklist_id?: string;
  }) {
    const { error } = await admin.from("timeline_events").insert({
      workspace_id: wsId,
      project_id: projectId,
      actor_kind: "user",
      actor_user_id: userId,
      actor_name: actorName,
      ...row,
    });
    if (error) fail(`Could not write a timeline row: ${error.message}`);
  }

  // 1. The project, its creator's assignment, and the first timeline row —
  //    what create_project does.
  const { data: project, error: projErr } = await admin
    .from("projects")
    .insert({
      workspace_id: wsId,
      name: PROJECT_NAME,
      customer_name: "Harbor Grill",
      site_address: "214 Lakeview Ave",
      site_city: "Chicago",
      site_state: "IL",
      site_postal_code: "60614",
      external_ref: "48213",
      created_by: userId,
    })
    .select("id")
    .single();
  if (projErr) fail(`Could not create the project: ${projErr.message}`);
  const projectId = project.id;

  await logTimeline({ type: "project_created", summary: `${actorName} created the project` });

  const { error: assignErr } = await admin.from("project_assignments").insert({
    project_id: projectId,
    user_id: userId,
    workspace_id: wsId,
    assigned_by: userId,
  });
  if (assignErr) fail(`Could not assign the creator: ${assignErr.message}`);

  // create_project never logs the creator's own assignment; the trigger just
  // did (separate transaction), so take that row back out.
  const { error: selfRowErr } = await admin
    .from("timeline_events")
    .delete()
    .eq("project_id", projectId)
    .eq("type", "staff_assigned");
  if (selfRowErr) fail(`Could not drop the self-assign row: ${selfRowErr.message}`);

  // 2. The four stages, copied from the global templates like add_stage does.
  const { data: templates, error: tplErr } = await admin
    .from("checklist_templates")
    .select("id, name, stage_kind, checklist_template_items(position, text, help_text, requires_photo)")
    .is("workspace_id", null)
    .is("archived_at", null);
  if (tplErr) fail(`Could not read the templates: ${tplErr.message}`);

  const stageOrder = ["site_readiness", "install", "startup_test", "handoff"];
  const checklistsByKind = new Map<string, { id: string; title: string }>();

  for (const [i, kind] of stageOrder.entries()) {
    const tpl = (templates ?? []).find((t) => t.stage_kind === kind);
    if (!tpl) return fail(`No global template with stage_kind ${kind}. Run the migrations first.`);

    const { data: stage, error: stageErr } = await admin
      .from("stages")
      .insert({
        project_id: projectId,
        workspace_id: wsId,
        position: i + 1,
        name: tpl.name,
        kind: tpl.stage_kind,
      })
      .select("id")
      .single();
    if (stageErr) fail(`Could not create the ${kind} stage: ${stageErr.message}`);

    const { data: checklist, error: listErr } = await admin
      .from("checklists")
      .insert({
        stage_id: stage.id,
        project_id: projectId,
        workspace_id: wsId,
        title: tpl.name,
        template_id: tpl.id,
      })
      .select("id")
      .single();
    if (listErr) fail(`Could not create the ${kind} checklist: ${listErr.message}`);
    checklistsByKind.set(kind, { id: checklist.id, title: tpl.name });

    const { error: itemsErr } = await admin.from("checklist_items").insert(
      tpl.checklist_template_items.map((item) => ({
        checklist_id: checklist.id,
        project_id: projectId,
        workspace_id: wsId,
        position: item.position,
        text: item.text,
        help_text: item.help_text,
        requires_photo: item.requires_photo,
      })),
    );
    if (itemsErr) fail(`Could not copy the ${kind} items: ${itemsErr.message}`);

    await logTimeline({
      type: "stage_added",
      summary: `${actorName} added the stage "${tpl.name}"`,
      stage_id: stage.id,
    });
  }

  // 3. Five equipment lines in one insert (the statement trigger logs one
  //    counted timeline row), with internal prices only the dealer sees.
  const equipmentLines = [
    { tag: "WIC-1", manufacturer: "Polar Line", model: "PL-8x10", description: "Walk-in cooler panels, 8x10", serial_number: "PL8X10-44821", po_number: "48213", warranty_summary: "1 year parts and labor, 5 years compressor", cost: 845000, price: 1190000 },
    { tag: "WIC-CU-1", manufacturer: "Polar Line", model: "CU-2HP", description: "Condensing unit, 2 HP remote", serial_number: "CU2-99120", po_number: "48213", warranty_summary: "1 year parts and labor, 5 years compressor", cost: 231000, price: 315000 },
    { tag: "WIC-EV-1", manufacturer: "Polar Line", model: "EV-LP40", description: "Low-profile evaporator coil", serial_number: "EVLP-55341", po_number: "48213", warranty_summary: "1 year parts and labor", cost: 98000, price: 139500 },
    { tag: "WIC-DR-1", manufacturer: "Polar Line", model: "DR-36", description: "Walk-in door with hardware and heater wire", serial_number: "DR36-10288", po_number: "48213", warranty_summary: "1 year parts and labor", cost: 164000, price: 224000 },
    { tag: "DM-1", manufacturer: "WashPro", model: "WD-66", description: "Door-type dish machine", serial_number: "WD66-20417", po_number: "48214", warranty_summary: "2 years parts and labor", cost: 755000, price: 955000 },
  ];

  const { data: equipment, error: eqErr } = await admin
    .from("equipment")
    .insert(
      equipmentLines.map((line) => ({
        project_id: projectId,
        workspace_id: wsId,
        tag: line.tag,
        manufacturer: line.manufacturer,
        model: line.model,
        description: line.description,
        serial_number: line.serial_number,
        quantity: 1,
        po_number: line.po_number,
        warranty_summary: line.warranty_summary,
        service_contact_name: "Summit Service",
        service_contact_phone: "+15552017788",
      })),
    )
    .select("id, tag");
  if (eqErr) fail(`Could not create the equipment: ${eqErr.message}`);

  const { error: internalErr } = await admin.from("equipment_internal").insert(
    (equipment ?? []).map((row) => {
      const line = equipmentLines.find((l) => l.tag === row.tag);
      return {
        equipment_id: row.id,
        workspace_id: wsId,
        unit_cost_cents: line?.cost ?? null,
        sell_price_cents: line?.price ?? null,
      };
    }),
  );
  if (internalErr) fail(`Could not write the internal prices: ${internalErr.message}`);

  // The walk-in pieces belong to the install checklist.
  const installChecklist = checklistsByKind.get("install");
  if (installChecklist) {
    const walkInIds = (equipment ?? [])
      .filter((e) => e.tag?.startsWith("WIC-"))
      .map((e) => e.id);
    const { error: tickErr } = await admin.from("checklist_equipment").insert(
      walkInIds.map((id) => ({
        checklist_id: installChecklist.id,
        equipment_id: id,
        project_id: projectId,
        workspace_id: wsId,
      })),
    );
    if (tickErr) fail(`Could not tick the install equipment: ${tickErr.message}`);
  }

  // 4. The four field participants (their row trigger logs each add), then
  //    each stage's checklist is assigned to its person.
  const people = [
    { tag: "maria", fullName: "Maria Lopez", company: "Northline Builders", type: "gc", stage: "site_readiness" },
    { tag: "tom", fullName: "Tom Reyes", company: "Reyes Installation", type: "installer", stage: "install" },
    { tag: "sam", fullName: "Sam Ortiz", company: "Summit Service", type: "service_contractor", stage: "startup_test" },
    { tag: "kevin", fullName: "Kevin Park", company: "Harbor Grill", type: "end_user", stage: "handoff" },
  ];

  for (const person of people) {
    const { data: participant, error: partErr } = await admin
      .from("participants")
      .insert({
        project_id: projectId,
        workspace_id: wsId,
        type: person.type,
        full_name: person.fullName,
        company_name: person.company,
        email: plusEmail(person.tag),
        preferred_channel: "email",
        created_by: userId,
      })
      .select("id")
      .single();
    if (partErr) fail(`Could not add ${person.fullName}: ${partErr.message}`);

    const checklist = checklistsByKind.get(person.stage);
    if (!checklist) continue;
    const { error: assignListErr } = await admin
      .from("checklists")
      .update({ participant_id: participant.id })
      .eq("id", checklist.id);
    if (assignListErr) fail(`Could not assign ${person.fullName}: ${assignListErr.message}`);

    await logTimeline({
      type: "checklist_assigned",
      summary: `${actorName} assigned "${checklist.title}" to ${person.fullName}`,
      checklist_id: checklist.id,
    });
  }

  // 5. The triggers ran with no signed-in user, so their rows say "A
  //    teammate" — in the actor columns and inside the summary text itself.
  //    Everything this seed caused belongs to the seeding user.
  const { data: toFix, error: toFixErr } = await admin
    .from("timeline_events")
    .select("id, summary")
    .eq("project_id", projectId);
  if (toFixErr) fail(`Could not read the timeline: ${toFixErr.message}`);
  for (const row of toFix ?? []) {
    const { error: fixErr } = await admin
      .from("timeline_events")
      .update({
        actor_kind: "user",
        actor_user_id: userId,
        actor_name: actorName,
        summary: row.summary.replace(/^A teammate\b/, actorName),
      })
      .eq("id", row.id);
    if (fixErr) fail(`Could not stamp a timeline row: ${fixErr.message}`);
  }

  const { data: fixed, error: fixedErr } = await admin
    .from("timeline_events")
    .select("type, summary, actor_name, created_at")
    .eq("project_id", projectId)
    .order("created_at");
  if (fixedErr) fail(`Could not read the timeline back: ${fixedErr.message}`);

  console.log("\nTimeline, oldest first:");
  for (const event of fixed ?? []) {
    console.log(`  ${event.created_at}  ${event.summary}`);
  }

  const leftovers = (fixed ?? []).filter(
    (e) => e.actor_name === "A teammate" || e.summary.includes("A teammate"),
  );
  if (leftovers.length > 0) {
    fail(`${leftovers.length} timeline row(s) still say "A teammate".`);
  }
  // The timeline has to read naturally, in this exact order.
  const expectedSequence = [
    "project_created",
    "stage_added",
    "stage_added",
    "stage_added",
    "stage_added",
    "equipment_added",
    "participant_added",
    "checklist_assigned",
    "participant_added",
    "checklist_assigned",
    "participant_added",
    "checklist_assigned",
    "participant_added",
    "checklist_assigned",
  ];
  const actualSequence = (fixed ?? []).map((e) => e.type);
  if (actualSequence.join(",") !== expectedSequence.join(",")) {
    fail(`The timeline is out of order:\n  got      ${actualSequence.join(", ")}\n  expected ${expectedSequence.join(", ")}`);
  }

  console.log(`\nSeeded "${PROJECT_NAME}" (${projectId}).`);
  console.log(`Open it at /w/${wsId}/p/${projectId}`);
  console.log(
    `Participants' emails: ${people.map((p) => plusEmail(p.tag)).join(", ")}`,
  );
}

await main();
