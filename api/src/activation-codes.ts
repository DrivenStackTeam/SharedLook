import { createHash, randomBytes } from "node:crypto";

import { normalizeActivationCode } from "@sharedlook/shared";

// No 0/O, 1/I/L: an activation code gets read out loud over the phone.
// 31 characters × 12 positions ≈ 60 random bits.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateActivationCode(): string {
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

// Only this hash is ever stored or sent to the database, as a \x-prefixed
// hex string (how PostgREST takes bytea).
export function hashActivationCode(code: string): string {
  return createHash("sha256").update(normalizeActivationCode(code)).digest("hex");
}
