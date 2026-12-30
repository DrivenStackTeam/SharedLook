# 003 — Projects, equipment, stages and the timeline (dealer side)

## What changed

The first real product surface. A dealer Administrator or Manager can now:

1. **Create a project** from the workspace home (which is now the projects
   list), with customer, site address and a US state picker.
2. **Add its equipment** — by hand on an equipment record page, or by
   **importing a CSV** (parsed and checked in the browser, previewed with
   per-line errors, then imported all-or-nothing, up to 500 rows in one
   batch). Unit cost and sell price live in a separate **Internal** section
   that only Administrators and the project's Managers can see or edit —
   other roles never receive those rows from the database at all.
3. **Build the stage chain** from the four built-in templates (GC site
   readiness, equipment install, startup and test, handoff review — sample
   steps, meant to be replaced with client-approved ones). Stages can be
   renamed, reordered, removed; their checklist items edited; equipment
   ticked onto a checklist; a field participant assigned — all of it only
   while the stage is still locked.
4. **Add people**: field participants (GC, installer, service contractor,
   end user — name, company, phone/email, preferred channel) and workspace
   staff assignments. Removing a participant is **soft** — the row stays
   (the next task's links and photos will point at it) but they vanish from
   every list and picker and are unassigned from locked checklists.
5. **Read the timeline**: every change above writes one plain-English row —
   "Mia Manager added the stage \"Equipment install\"", "… imported 12
   equipment items from a CSV file". Names and counts only; prices and note
   text never appear in a summary.

There's also a demo seed: `npm run demo:seed -- --email <your email>`
creates one believable project ("Lakeview Kitchen – walk-in cooler" for
Harbor Grill) in your first active workspace — five equipment lines with
internal prices, the four stages, and four participants whose emails are
yours with `+maria` / `+tom` / `+sam` / `+kevin` added, so later sends all
land in your inbox. Running it twice never creates a second project.

## Why

This is the core loop of the pivot plan: before links, photos and sending
can exist, a dealer needs projects with equipment, an ordered stage chain
built from templates, people to point the stages at, and a timeline that
records who did what. Everything later (magic links, evidence, handoff)
hangs off these tables.

## What you'll see

- `/w/<workspace-id>` is now the **projects list**: each card shows the
  project name, customer, current stage and a status chip. "New project"
  shows only for Administrators and Managers.
- A project opens with tabs **Overview · Equipment · People · Timeline**.
  Overview shows the stage chain in order with assignee and "n of N items";
  "Add stage" opens the template picker.
- A stage card opens the **stage editor**: rename, move up/down, remove,
  edit checklist items, tick the equipment the checklist covers, assign a
  participant. Everything is disabled with an explanation once a stage is
  no longer locked.
- On the Equipment tab, "Import from CSV" reads a file in the browser and
  shows a preview — valid count, the first rows, and every problem as
  "Line 7 — quantity: …" — before anything is written.
- Contributors and viewers see their assigned projects read-only: no "New
  project", no edit buttons, and no Internal prices anywhere.

## Database changes

Two migrations, both applied to SharedLook-Foodservice:

- **`20261223170000_foodservice_projects.sql`** — twelve tables:
  `projects`, `project_assignments`, `participants`, `equipment`,
  `equipment_internal`, `checklist_equipment`, `stages`, `checklists`,
  `checklist_items`, `timeline_events`, `checklist_templates`,
  `checklist_template_items`. With them:
  - Helpers `private.project_role(p)` / `private.can_see_project(p)`
    (ARCHITECTURE §8.1, without the collaborator branch — no invited
    companies yet) and `private.caller_name()` rebuilt against profiles.
  - RLS on every table, explicit grants (nothing for anon), policies per
    §8.2. Column-level grants keep status and result columns unwritable
    from the browser; `only_decision_functions` guard triggers protect
    stage/checklist status and direct timeline writes.
  - **Composite foreign keys** make cross-project pairs unrepresentable in
    the schema itself (not just in the RPCs): a checklist can only point at
    a participant of its own project, checklist items and equipment ticks
    only at their own project's checklist and equipment, and every child's
    `workspace_id` can never disagree with its project's.
  - Security-invoker RPCs (RLS decides): `create_project`, `add_stage`,
    `rename_stage`, `move_stage`, `remove_stage`, `add/update/
    remove_checklist_item`, `set_checklist_participant`,
    `set_checklist_equipment`, `import_equipment` (max 500 rows, one
    `import_batch_id` per call).
  - Timeline triggers for direct writes: equipment adds/removes (one row
    per statement — a CSV import logs once, with the count), participant
    adds and soft removes, staff assignments. Summaries are fixed
    names-only templates.
- **`20261223170001_seed_global_templates.sql`** — the four global
  templates with 8–12 realistic commercial-kitchen steps each, photo
  required where a photo genuinely proves the step. Descriptions say
  "Sample — replace with client-approved steps."

`shared/src/database.types.ts` regenerated.

## Files touched

**supabase/**
- `migrations/20261223170000_foodservice_projects.sql` (new)
- `migrations/20261223170001_seed_global_templates.sql` (new)

**shared/**
- `src/csv.ts` (new): small RFC-4180 CSV parser (quotes, commas and line
  breaks inside quotes) — no new library.
- `src/equipment.ts` (new): CSV header list and zod row schema — dollars to
  cents, quantity default 1, phone normalized, tag-or-model required.
- `src/phone.ts` (new): `US_PHONE` and `normalizeUsPhone` moved here so
  `equipment.ts` can use them without an import cycle.
- `src/index.ts`: re-exports for all of the above.
- `src/database.types.ts`: regenerated.

**web/ — shared components**
- `src/components/layout/Screen.tsx`: new `width="wide"` option — project
  pages stay phone-first and widen on desktop.
- `src/components/ui/` new: `tabs`, `badge`, `empty-state`, `item-card`,
  `select`.

**web/ — pages, hooks and routing**
- `src/pages/Workspace.tsx`: rewritten into the projects list.
- `src/pages/projects/` (new): `NewProject`, `ProjectPage`, `OverviewTab`,
  `EquipmentTab`, `PeopleTab`, `TimelineTab`, `StageEditor`,
  `EquipmentRecord`, `ImportCsv`, `labels.ts`.
- `src/hooks/use-projects.ts`, `src/hooks/use-project.ts` (new): all the
  queries and mutations, one cache key family per project.
- `src/lib/equipment-csv.test.ts` (new): parser and schema tests.
- `src/App.tsx`: the new routes.

**api/**
- `scripts/test-rls.ts`: checks 11–18 added (~70 new assertions) — see
  "How to check it".
- `scripts/demo-seed.ts` (new): the demo project seed.
- `package.json` + root `package.json`: `demo:seed` script.

**docs/**
- `sample-equipment.csv` (new): a five-line example file for the importer.

## How to check it

1. `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:rls` —
   all pass. The RLS script now also proves: project visibility per role;
   `insert … returning` on projects; the equipment_internal access matrix;
   composite-FK refusals across projects and workspaces; locked-stage-only
   editing (RPC and direct); `remove_stage` under a manager's own grants;
   the timeline triggers (exact wording, one counted row per CSV import, no
   prices anywhere); soft participant removal; suspension hiding
   everything.
2. `npm run dev`, sign in, create a project, add a stage from a template,
   rename and reorder it, edit an item, add equipment with prices, add a
   participant, assign them to a stage — then read the Timeline tab.
3. On the Equipment tab, import `docs/sample-equipment.csv` (preview shows
   5 valid rows), then break a line in a copy — the preview pins the error
   to its line and the import button stays off until the file is clean.
4. `npm run demo:seed -- --email <your email>` — needs an **active**
   workspace. Run it twice: the second run says "Already seeded" and
   changes nothing. The printed timeline reads naturally, newest last, with
   your name on every row.

## Things to know

- **Your account's workspace must be activated before the seed will run.**
  The seed refuses to run against a `pending_activation` workspace — enter
  an activation code in the app first (`npm run platform:code` creates
  one).
- Deliberate departures from the Figma frames: the project page's tabs are
  Overview / Equipment / People / Timeline (the frames show Overview /
  Schedule / Equipment / Documents — schedule and documents don't exist
  yet); where the design shows "installation jobs" we build the ordered
  stages, per the current plan; there's no bottom tab bar yet; sign-out
  moved to an icon button on the projects list.
- Stage structure is editable **only while a stage is locked**. Nothing
  unlocks stages yet — that's the sending/release task — so today
  everything is editable; the rule is already enforced everywhere so
  nothing needs revisiting later.
- The timeline keeps the full history on purpose (soft-removed
  participants, removed equipment and stages stay in old rows by name).
  No timeline row ever contains a price or note text — test:rls asserts
  this.
- `import_equipment` is all-or-nothing by design: a file with any bad row
  imports nothing, and the browser shows exactly which lines to fix.
- The demo seed writes with the service key, so the database triggers would
  stamp "A teammate" as the actor; the script re-stamps every row it
  caused with your name and **fails loudly** if any row still reads "A
  teammate" or the order is wrong — it can't silently leave a bad-looking
  demo.
- The CSV parser is ~60 lines in shared/ rather than a library (rule 8);
  it handles quoted fields, escaped quotes, commas and line breaks inside
  quotes, and CRLF files.
