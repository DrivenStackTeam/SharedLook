// "2026-12-14" -> "Dec 14, 2026". Built from the parts because
// new Date("2026-12-14") is parsed as UTC midnight, which shows as the
// previous day in US timezones.
export function formatDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// "+15551234567" -> "(555) 123-4567". Phones are stored as E.164; anything
// else is shown as it was stored.
export function formatPhone(phone: string): string {
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(phone);
  if (!match) return phone;
  return `(${match[1]}) ${match[2]}-${match[3]}`;
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
