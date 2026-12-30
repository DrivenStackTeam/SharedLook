// Accepts the common US ways of writing a phone number: 555-123-4567,
// (555) 123-4567, 555.123.4567, 5551234567, +1 555 123 4567.
export const US_PHONE =
  /^(?:\+1[ .-]?)?(?:\(\d{3}\)[ .-]?|\d{3}[ .-]?)\d{3}[ .-]?\d{4}$/;

// A phone number that passed US_PHONE, rewritten as E.164 (+15551234567).
// Phone numbers are stored in this form only.
export function normalizeUsPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  const local =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return `+1${local}`;
}
