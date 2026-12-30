import { z } from "zod";

import { US_PHONE, normalizeUsPhone } from "./phone";

// The equipment CSV import. The browser parses the file, validates every row
// with these schemas (showing per-row errors in the preview), and sends the
// transformed rows to the import_equipment database function, which enforces
// the same 500-row cap and the tag-or-model rule again.

// The column names an import file may use. Order doesn't matter; unknown
// columns are ignored.
export const EQUIPMENT_CSV_HEADERS = [
  "tag",
  "manufacturer",
  "model",
  "description",
  "serial_number",
  "quantity",
  "po_number",
  "warranty_summary",
  "service_contact_name",
  "service_contact_phone",
  "unit_cost",
  "sell_price",
] as const;

export const EQUIPMENT_IMPORT_MAX_ROWS = 500;

// "" -> null; anything else must be plain text.
const optionalText = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v));

// "" -> 1; otherwise a whole number of units.
const quantityField = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return 1;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1) {
      ctx.addIssue({ code: "custom", message: "Quantity must be a whole number, 1 or more." });
      return z.NEVER;
    }
    return n;
  });

// Dollars in the file ("1234.50", "$1,234.50") become integer cents, the only
// form money takes in the database.
const dollarsField = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const cleaned = v.replace(/[$,]/g, "");
    if (cleaned === "") return null;
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      ctx.addIssue({ code: "custom", message: "Enter dollars, like 1234.50." });
      return z.NEVER;
    }
    return Math.round(Number(cleaned) * 100);
  });

const phoneField = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    if (!US_PHONE.test(v)) {
      ctx.addIssue({ code: "custom", message: "Enter a US phone number, like (555) 123-4567." });
      return z.NEVER;
    }
    return normalizeUsPhone(v);
  });

// One CSV line, keyed exactly as import_equipment reads it. Missing cells
// should be passed as "" (parseCsvTable already does).
export const equipmentCsvRowSchema = z
  .object({
    tag: optionalText,
    manufacturer: optionalText,
    model: optionalText,
    description: optionalText,
    serial_number: optionalText,
    quantity: quantityField,
    po_number: optionalText,
    warranty_summary: optionalText,
    service_contact_name: optionalText,
    service_contact_phone: phoneField,
    unit_cost: dollarsField,
    sell_price: dollarsField,
  })
  .transform((row, ctx) => {
    if (row.tag === null && row.model === null) {
      ctx.addIssue({ code: "custom", path: ["tag"], message: "Every row needs a tag or a model." });
      return z.NEVER;
    }
    const { unit_cost, sell_price, ...rest } = row;
    return {
      ...rest,
      unit_cost_cents: unit_cost,
      sell_price_cents: sell_price,
    };
  });

export type EquipmentImportRow = z.infer<typeof equipmentCsvRowSchema>;

export const importEquipmentRowsSchema = z
  .array(equipmentCsvRowSchema)
  .min(1, "The file has no rows to import.")
  .max(EQUIPMENT_IMPORT_MAX_ROWS, "A CSV import is limited to 500 rows.");
