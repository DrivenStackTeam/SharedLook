// Platform admin tooling, run from the repo root with the secret key:
//
//   npm run platform:admin -- --email teresa@example.com
//   npm run platform:code  -- --label "Westbridge pilot" [--plan pilot]
//                             [--seats 20] [--uses 1] [--days 30]
//
// "admin" makes an existing account a platform admin. "code" creates an
// activation code: the readable SLK-XXXX-XXXX-XXXX form is printed exactly
// once, and only the SHA-256 of its normalized form is stored. Both go
// through the service-role-only database functions, which write the
// audit_log row in the same transaction.
//
// Needs api/.env with SUPABASE_URL and SUPABASE_SECRET_KEY. As a guard
// against a stale .env, the script refuses to run when SUPABASE_URL doesn't
// match the project the Supabase CLI is linked to.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { createClient } from "@supabase/supabase-js";
import { normalizeActivationCode, type Database } from "@sharedlook/shared";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Copy api/.env.example to api/.env and fill it in.`);
    process.exit(1);
  }
  return value;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SECRET_KEY = requireEnv("SUPABASE_SECRET_KEY");

// Refuse to touch anything but the CLI-linked project.
const projectHost = new URL(SUPABASE_URL).host;
const refFile = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../supabase/.temp/project-ref",
);
if (existsSync(refFile)) {
  const linkedRef = readFileSync(refFile, "utf8").trim();
  if (!projectHost.startsWith(`${linkedRef}.`)) {
    fail(
      `SUPABASE_URL points at ${projectHost}, but the Supabase CLI is linked to ` +
        `${linkedRef}. Fix api/.env before running platform commands.`,
    );
  }
}
console.log(`Project: ${projectHost}`);

const admin = createClient<Database>(SUPABASE_URL, SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ---------------------------------------------------------------------------
// admin --email <email>
// ---------------------------------------------------------------------------

async function findUserIdByEmail(email: string): Promise<string | null> {
  const wanted = email.trim().toLowerCase();
  // The admin API has no lookup by email; page through. Fine at this scale.
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) fail(`Could not list users: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === wanted);
    if (hit) return hit.id;
    if (data.users.length < 1000) return null;
  }
}

async function addAdmin(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: { email: { type: "string" } },
  });
  if (!values.email) fail("Usage: npm run platform:admin -- --email <email>");

  const userId = await findUserIdByEmail(values.email);
  if (userId === null) {
    fail(`No account found for ${values.email}. They must sign up first.`);
  }

  const { error } = await admin.rpc("platform_add_admin", { p_user: userId });
  if (error) fail(`platform_add_admin failed: ${error.message}`);

  console.log(`${values.email} is now a platform admin.`);
}

// ---------------------------------------------------------------------------
// code --label "<label>" [--plan pilot] [--seats 20] [--uses 1] [--days 30]
// ---------------------------------------------------------------------------

// No 0/O, 1/I/L: an activation code gets read out loud over the phone.
// 31 characters × 12 positions ≈ 60 random bits.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateCode(): string {
  const chars: string[] = [];
  while (chars.length < 12) {
    // Rejection sampling keeps the distribution uniform: 248 = 8 × 31, so a
    // byte below 248 maps evenly onto the alphabet and anything above is
    // thrown away instead of skewing toward the first characters.
    const [byte] = randomBytes(1);
    if (byte < 248) chars.push(CODE_ALPHABET[byte % CODE_ALPHABET.length]);
  }
  const groups = [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)];
  return `SLK-${groups.map((g) => g.join("")).join("-")}`;
}

function parsePositiveInt(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) fail(`--${name} must be a positive whole number.`);
  return parsed;
}

async function createCode(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      label: { type: "string" },
      plan: { type: "string" },
      seats: { type: "string" },
      uses: { type: "string" },
      days: { type: "string" },
    },
  });
  if (!values.label) {
    fail(
      'Usage: npm run platform:code -- --label "<label>" [--plan pilot] [--seats 20] [--uses 1] [--days 30]',
    );
  }

  const plan = values.plan ?? "pilot";
  const seats = parsePositiveInt(values.seats, "seats", 20);
  const uses = parsePositiveInt(values.uses, "uses", 1);
  const days = parsePositiveInt(values.days, "days", 30);
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const code = generateCode();
  const hash = createHash("sha256").update(normalizeActivationCode(code)).digest("hex");

  const { data, error } = await admin.rpc("platform_create_activation_code", {
    // PostgREST takes bytea as a \x-prefixed hex string.
    p_code_hash: `\\x${hash}`,
    p_label: values.label,
    p_plan: plan,
    p_seat_limit: seats,
    p_max_uses: uses,
    p_expires_at: expiresAt.toISOString(),
  });
  if (error) fail(`platform_create_activation_code failed: ${error.message}`);

  console.log("");
  console.log(`Activation code (shown once, not stored anywhere):`);
  console.log("");
  console.log(`  ${code}`);
  console.log("");
  console.log(`Label:   ${values.label}`);
  console.log(`Plan:    ${plan}, ${seats} seats`);
  console.log(`Uses:    ${uses}`);
  console.log(`Expires: ${expiresAt.toISOString()}`);
  console.log(`Id:      ${String(data)}`);
}

// ---------------------------------------------------------------------------

const command = process.argv[2];
if (command === "admin") {
  await addAdmin();
} else if (command === "code") {
  await createCode();
} else {
  fail("Usage: platform.ts <admin|code> [options]");
}
