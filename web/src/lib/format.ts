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

// A stored timestamp -> "Dec 2, 6:30 PM" in the viewer's own timezone.
// Used for update times, which are recent, so the year stays out.
export function formatDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Cents -> "$428.00". The currency code comes off the row itself (USD by
// default), so nothing here hard-codes a symbol.
export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).format(cents / 100);
  } catch {
    // An unknown currency code: show the number with the code as stored.
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

// "USD" -> "$", "GBP" -> "£". Labels the expense amount input with the
// change's own currency instead of a hard-coded dollar sign.
export function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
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

// Two first letters of the name's first two words: "Westbridge Foodservice"
// becomes "WF". Used for workspace avatars.
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => word !== "")
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}
