import { randomInt } from "node:crypto";

// Every character reads unambiguously when passed on by hand or out loud:
// no 0/O and no 1/l/I. 57 characters at length 12 is about 2^70 guesses.
const ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const TEMP_PASSWORD_LENGTH = 12;

export function generateTempPassword(): string {
  let password = "";
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
    password += ALPHABET[randomInt(ALPHABET.length)];
  }
  return password;
}
