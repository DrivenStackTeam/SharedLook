// Activation codes are compared by SHA-256 hash, so both sides of the
// comparison must hash the exact same string. This is that string: upper case,
// with every space and hyphen removed. The platform script that creates a code
// and the activate route that redeems one both normalize before hashing, so
// "slk 7q4m-x9td 2kpa" and "SLK-7Q4M-X9TD-2KPA" are the same code.
export function normalizeActivationCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]/g, "");
}
