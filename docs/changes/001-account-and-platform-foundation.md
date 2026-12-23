# 001 — Account and platform foundation

## What changed

The residential contractor app was set aside and the first slice of the
foodservice platform went in: workspaces, memberships, profiles, platform
admins, activation codes, an append-only audit log, the onboarding function
`create_workspace`, the five platform functions, and two command-line tools
for platform work. The web app is trimmed to sign-in, sign-up and a
placeholder home screen; the api serves only `/health` for now. All of it is
live on the SharedLook-Foodservice Supabase project and covered by a rewritten
`test:rls` (61 checks, all passing).

## Why

The foodservice design (ARCHITECTURE §7–§8) needs its own `projects` and
`memberships` tables, which clash with the residential names, and its account
model (one person in many workspaces) contradicts the residential one-company
rule. Rather than deleting the old data model, every residential table moved
into a `residential` schema that no API role can reach, and the code that
depended on it was disconnected or removed. That gives the new build a clean
`public` schema while keeping the old tables recoverable.

## What you'll see

- Sign-up and sign-in work against the new project. Creating an account sends
  a confirmation email; until you confirm, there is no session.
- After signing in you land on a placeholder home screen that lists your
  workspaces and their status. There is no way to create a workspace from the
  browser yet — that screen is the next task. (The function behind it,
  `create_workspace`, is finished and tested.)
- Two new commands, run from the repo root with the secret key:
  - `npm run platform:admin -- --email <email>` makes an existing account a
    platform admin.
  - `npm run platform:code -- --label "<label>" [--plan pilot] [--seats 20]
    [--uses 1] [--days 30]` creates an activation code and prints it exactly
    once. Only the SHA-256 of the code is stored.

## Database changes

Four migrations:

1. **residential_set_aside** — drops every policy on the 13 residential
   tables, drops the two storage policies on the `captures` bucket, drops the
   functions the new design replaces (`create_organization`, `create_project`,
   `claim_capture`, `save_capture_results`, `decide_change`,
   `accept_all_tier2`, `publish_client_update`, `mark_capture_seen`,
   `assign_task`, `private.is_member`, `private.has_role`,
   `private.can_see_project`, `private.apply_change`, and additionally
   `private.caller_name`, which reads the moved memberships table), revokes
   all client grants, then moves the 13 tables into a new `residential`
   schema with no usage grants at all. `private.only_decision_functions()`
   stays — the pattern returns with the status functions.
2. **platform_tables** — `platform_admins`, `activation_codes` (hash only) and
   `audit_log`. No grants and no policies for browser roles. `audit_log`
   allows insert and select only, even for `service_role`, and a trigger
   raises on any update or delete.
3. **workspaces** — `workspaces`, `workspace_limits`, `profiles`,
   `memberships`; the helper `private.workspace_role(ws, active_only)` that
   every policy leans on; and `create_workspace(name, state, activities,
   other)`, which creates the workspace as `pending_activation` with a `pilot`
   limits row and an administrator-owner membership, and writes its audit row.
   One person may create several workspaces.
4. **platform_functions** — `platform_add_admin`,
   `platform_create_activation_code`, `platform_revoke_activation_code`,
   `platform_set_workspace_status` (reason required to suspend) and
   `redeem_activation_code`, all callable by `service_role` only, each writing
   its audit row in the same transaction. Redemption answers the same
   `'invalid'` for every failure — used, expired, revoked, unknown and
   non-administrator all look alike from outside.

## Files touched

Database
- `supabase/migrations/20261223145106_residential_set_aside.sql` (new)
- `supabase/migrations/20261223145107_platform_tables.sql` (new)
- `supabase/migrations/20261223145108_workspaces.sql` (new)
- `supabase/migrations/20261223145109_platform_functions.sql` (new)

Shared
- `shared/src/activation.ts` (new) — `normalizeActivationCode()`: upper case,
  spaces and hyphens removed. Everything that hashes a code goes through it,
  so a code typed as `slk 7q4m-x9td 2kpa` still matches.
- `shared/src/index.ts` — re-exports it.
- `shared/src/database.types.ts` — regenerated from the new schema.

API
- `api/scripts/platform.ts` (new) — the two platform commands. Refuses to run
  when `SUPABASE_URL` doesn't match the project the Supabase CLI is linked to.
- `api/scripts/test-rls.ts` — rewritten for the new schema (same real-sign-in
  approach and cleanup; the same linked-project guard).
- `api/src/activation.test.ts` (new) — unit tests for the normalizer.
- `api/src/index.ts`, `api/src/app.ts` — the capture, homeowner and teammates
  routers and the processing loop are disconnected; `/health` remains.
- `api/src/config.ts`, `api/.env.example` — the api now needs only the
  Supabase values, `WEB_ORIGIN` and `PORT`; the AI variables left with the
  processing code.
- Removed: `captures.ts`, `public.ts`, `teammates.ts`, `temp-password.ts`
  (with their tests), the whole `processing/` folder, `try-capture.ts`.

Web
- `web/src/pages/Home.tsx` (new) — placeholder home with the workspace list.
- `web/src/hooks/use-auth.ts` — loads a list of memberships (one person, many
  workspaces) with each workspace's name and status.
- `web/src/App.tsx`, `web/src/routes/redirect.ts` + test,
  `web/src/routes/guards.tsx` — routes are `/signup`, `/login`,
  `/set-password`, `/home`; the onboarding area is gone until its screen
  returns; `RoleGuard` went with the role model it guarded.
- `web/src/pages/SignUp.tsx`, `SetPassword.tsx` — small copy and redirect
  fixes.
- Removed: the residential pages (`Jobs`, `JobNew`, `JobDetail`, `Capture`,
  `UpdateDetail`, `Review`, `ReviewCapture`, `Team`, `ClientTracking`, `Me`,
  `OnboardingCompany`), their hooks, `AppShell`, `capture-content.tsx`,
  `seen-tasks.ts` and two schema tests for removed flows.

Root
- `package.json` — `try:capture` removed; `platform:admin` and
  `platform:code` added.

## How to check it

1. `npm run typecheck`, `npm run lint`, `npm test` — all pass.
2. `npm run test:rls` — 61 checks against SharedLook-Foodservice, all pass.
3. `npm run dev`, open http://localhost:5173 and sign up with your email.
4. Expect "confirm your email" and no session. The email comes from
   onboarding@resend.dev — check spam if it doesn't show.
5. Confirm through the email, then sign in. You land on the placeholder home
   with "No workspaces yet".
6. `npm run platform:admin -- --email <your email>` — succeeds; a
   `platform_admins` row and a `platform.admin_add` audit row exist.
7. `npm run platform:code -- --label "first pilot"` — prints a code once;
   the `activation_codes` row holds only the hash.

## Things to know

- **The residential data still exists**, in the `residential` schema of the
  database, invisible to every API role. The residential code is on the
  `residential-final` tag and the `main` branch. Files that queried the old
  tables could not stay in the build (the regenerated types no longer know
  those tables), so they were removed rather than parked.
- **`private.caller_name` was also dropped**, beyond the agreed list: it
  reads the moved memberships table and would have failed on first call. It
  returns rebuilt on `profiles` with the timeline work.
- **The `captures` storage bucket kept its files but lost its browser
  policies** — they pointed into the moved schema and would have broken every
  authenticated storage request. Secret-key access only, until the new
  `evidence` bucket arrives.
- **Suspension in detail**: a member of a suspended workspace still sees the
  workspace row itself (so the app can say "suspended") and their own
  membership row; the rest of the roster, the limits, and everything else
  read nothing. `private.workspace_role` is the one place that enforces it.
- **audit_log rows written by test:rls stay forever** — the table refuses
  deletes even from the service role, which is one of the things the test
  proves. Expect a slow trickle of test rows in the dev project.
- **Auth email** goes out through Resend's SMTP from onboarding@resend.dev
  (about 30 an hour) until the real domain is verified.
- The api still lists the Anthropic and OpenAI packages in `package.json`;
  they are unused until transcription returns and were left to avoid lockfile
  churn.
