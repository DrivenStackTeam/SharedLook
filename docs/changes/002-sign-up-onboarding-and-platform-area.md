# 002 — Sign-up, onboarding and the platform area

## What changed

The app went from compile-only to a working, demoable flow. Three pieces:

1. **Accounts and onboarding (the phone-first screens).** Sign in, create an
   account, verify the email with a 6-digit code, reset a forgotten password,
   enter company details, pick business activities, enter an activation code,
   and land in the workspace. Every screen follows the Figma frames
   (F01–F13, F17, F20, F36–F37, F64–F68, F70) and the Design System v2
   tokens, which now live in one place (`web/src/index.css`).

2. **Workspace home and switching.** `/w/<workspace-id>` shows the workspace
   name, your role and status, with sign out. A pill at the top opens the
   workspace switcher (owned workspaces first, then ones shared with you),
   plus links to accept an invitation (placeholder) and create another
   workspace, which reuses the same onboarding steps.

3. **Teresa's platform area** at `/platform` (not linked from anywhere).
   Workspaces (list, search, detail, suspend with a required reason,
   reactivate), activation codes (create — the readable code is shown exactly
   once with a copy button — list, revoke) and the audit log. The API lets
   only platform admins in; **everyone else gets the same 404** no matter
   which route they try or whether they're signed in.

The API grew two route groups: `POST /workspaces/:id/activate` (rate limited
5/min per user and 20/hour per IP; every failure answers the same
`400 "That code isn't valid."`) and the `/platform/*` routes, where every
write goes through the service-role database functions with the acting
admin's user id, so each one lands in the audit log.

## Why

This is the first task on the foodservice build the pivot plan calls for: a
flow someone can click through end to end — from a blank browser to an
activated workspace — plus the tools Teresa needs to run pilots (codes,
suspension, audit trail) without touching the database by hand.

## What you'll see

- `npm run dev`, then http://localhost:5173 redirects to **Sign in**. On a
  phone-sized window the screens fill the viewport; on desktop they're a
  centred card.
- Creating an account walks the "Step n of 5" flow: details → email code →
  company → activities → activation. Wrong codes, expired links, wrong
  passwords and rate limiting all show the exact error states from the
  design (same wording).
- After activation, a dark "Your workspace is ready" screen, then the
  workspace home.
- http://localhost:5173/platform shows "Not found." unless your account has
  been made a platform admin with `npm run platform:admin`.

## Database changes

None. No new migrations; everything uses the tables and functions from 001.
(The demo and tests add permanent audit_log rows — that table is append-only
by design.)

## Files touched

**shared/**
- `src/workspace.ts` (new): US states, business activities, activate-workspace schemas.
- `src/platform.ts` (new): platform request/response shapes (suspend, create code, list rows).
- `src/index.ts`: exports for both.

**web/ — design system and shared components**
- `src/index.css`: rewritten — all Design System v2 colours, type ramp, radii, shadows as Tailwind theme tokens.
- `package.json`: font swapped `@fontsource-variable/geist` → `@fontsource-variable/inter` (the design uses Inter).
- `src/components/ui/`: `button`, `input`, `checkbox` restyled; new `field` (label/error/password + checklist), `note`, `step-header`, `code-input` (6-digit boxes), `sheet`, `state-picker`, `toast`.
- `src/components/`: new `logo.tsx` (approved artwork in `src/assets/`), `workspace-switcher.tsx`; `layout/Screen.tsx` + `layout/BackBar.tsx` (phone-first frame); `layout/AuthLayout.tsx` deleted.
- `src/lib/`: `api.ts` gained `apiGet`; `auth-errors.ts` wording updated to the design copy; `config.ts` reads `VITE_TERMS_URL`/`VITE_PRIVACY_URL`; `format.ts` gained `initialsOf`.

**web/ — pages and routing**
- `src/pages/`: `Login`, `SignUp` rewritten; new `Verify`, `ResetRequest`, `ResetNew`, `Invite` (placeholder), `Workspace`; `Home.tsx` and `SetPassword.tsx` deleted (the temporary-password flow is retired).
- `src/pages/onboarding/` (new): `Company`, `Activities`, `Activate`, `ActivateCode`, `Ready`, `CreateWorkspace`, `OnboardingLayout`, `draft.ts`.
- `src/pages/platform/` (new): `PlatformRoutes` (lazy chunk), `Workspaces`, `WorkspaceDetail`, `ActivationCodes`, `Audit`, `shared.tsx`.
- `src/routes/redirect.ts` + tests: the one pure function that decides where a visitor goes; `guards.tsx` rewritten around it.
- `src/hooks/`: `use-auth.ts` rewritten (memberships list, remembered active workspace, profile auto-create from the sign-up name); new `use-cooldown.ts`.
- `src/App.tsx`: all routes, `/platform/*` lazy-loaded.
- `.env.example` / `.env`: `VITE_TERMS_URL`, `VITE_PRIVACY_URL` added.

**api/**
- `src/workspaces.ts` (new): the activate route.
- `src/platform-auth.ts` (new): `requirePlatformAdmin` — same 404 for everyone else.
- `src/platform.ts` (new): the admin routes.
- `src/activation-codes.ts` (new): code generator + hasher, shared by the route and `scripts/platform.ts` (which now imports it).
- `src/app.ts`: both routers mounted; the error handler can now pass through messages the database wrote for the caller.
- `src/workspaces.test.ts`, `src/platform.test.ts` (new).

## How to check it

1. `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:rls` — all pass.
2. `npm run dev`. Create an account at http://localhost:5173 (real email),
   type the 6-digit code from the email, finish company details and
   activities.
3. Create an activation code: `npm run platform:code -- --label "demo"`,
   enter it on the activation screen — typing it lowercase with spaces also
   works. You land on "Your workspace is ready", then the workspace home.
4. Try a wrong code first: the error is the same no matter why it's wrong.
5. Make yourself a platform admin:
   `npm run platform:admin -- --email <your email>`, then open
   http://localhost:5173/platform — search workspaces, open yours, suspend
   it (reason required), see the member view show "suspended", reactivate,
   create a code in the browser (shown once, copy button), revoke it, and
   read the audit log — every one of those actions has a row.
6. Signed out or as a non-admin, every `/platform` URL and API route answers
   the same "Not found.".

## Things to know

- **Platform admins have no second factor yet.** Before production, the
  `/platform` area must require an authenticator (MFA) step on top of the
  password; today a platform admin's password alone unlocks it.
- Deliberate departures from the Figma frames: the F13 "Choose a plan"
  option, F17's "Choose a plan instead" button and F20's "Invite your team"
  button are left out (no self-serve billing or invitations yet); F09's
  company website and referral code fields are left out because the
  database has nowhere to store them yet.
- `VITE_TERMS_URL` and `VITE_PRIVACY_URL` point at placeholder pages on
  sharedlook.com — change them when the real pages exist. They're not
  secrets.
- Supabase sends every email itself (sign-up code, reset link) from
  **onboarding@resend.dev** (~30/hour) until the real domain is verified;
  the app sends no email. The sign-up template must contain `{{ .Token }}`
  (done) and the Site URL must match the web origin.
- Resetting a password signs out every session of that account on purpose —
  the confirmation screen says so ("other devices have been signed out").
- A profile row is created automatically on first verified sign-in, named
  from the sign-up form; someone who never typed a name (edge case) gets
  their email as the display name until profile editing exists.
- The activation route's rate limits live in the API process's memory —
  fine for one Railway instance; they'd need shared storage if the API ever
  scales to several.
- Demo and test runs leave rows in `audit_log` forever; that's the point of
  the table.
