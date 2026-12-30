import {
  equipmentCsvRowSchema,
  importEquipmentRowsSchema,
  parseCsv,
  parseCsvTable,
} from "@sharedlook/shared";
import { describe, expect, it } from "vitest";

describe("parseCsv", () => {
  it("splits plain rows and fields", () => {
    expect(parseCsv("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quoted fields with commas, quotes and line breaks", () => {
    const text = 'tag,description\nWIC-1,"Panels, 8x10, ""quick-ship"""\nDM-1,"two\nlines"';
    expect(parseCsv(text)).toEqual([
      ["tag", "description"],
      ["WIC-1", 'Panels, 8x10, "quick-ship"'],
      ["DM-1", "two\nlines"],
    ]);
  });

  it("handles CRLF endings and a trailing newline", () => {
    expect(parseCsv("a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("drops empty lines", () => {
    expect(parseCsv("a,b\n\n1,2\n  ,\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("parseCsvTable", () => {
  it("keys rows by lower-cased headers and fills missing cells", () => {
    const table = parseCsvTable("Tag,MODEL\nWIC-1");
    expect(table.headers).toEqual(["tag", "model"]);
    expect(table.rows).toEqual([{ tag: "WIC-1", model: "" }]);
  });
});

const BLANK = {
  tag: "",
  manufacturer: "",
  model: "",
  description: "",
  serial_number: "",
  quantity: "",
  po_number: "",
  warranty_summary: "",
  service_contact_name: "",
  service_contact_phone: "",
  unit_cost: "",
  sell_price: "",
};

describe("equipmentCsvRowSchema", () => {
  it("transforms a full row: dollars to cents, phone to E.164, quantity to a number", () => {
    const parsed = equipmentCsvRowSchema.parse({
      ...BLANK,
      tag: " WIC-1 ",
      manufacturer: "Polar Line",
      quantity: "2",
      service_contact_phone: "(555) 123-4567",
      unit_cost: "$1,250.00",
      sell_price: "1890.5",
    });
    expect(parsed.tag).toBe("WIC-1");
    expect(parsed.quantity).toBe(2);
    expect(parsed.service_contact_phone).toBe("+15551234567");
    expect(parsed.unit_cost_cents).toBe(125000);
    expect(parsed.sell_price_cents).toBe(189050);
  });

  it("defaults an empty quantity to 1 and empty cells to null", () => {
    const parsed = equipmentCsvRowSchema.parse({ ...BLANK, model: "PL-200" });
    expect(parsed.quantity).toBe(1);
    expect(parsed.tag).toBeNull();
    expect(parsed.unit_cost_cents).toBeNull();
  });

  it("refuses a row with neither tag nor model", () => {
    const result = equipmentCsvRowSchema.safeParse(BLANK);
    expect(result.success).toBe(false);
  });

  it.each([
    ["quantity", "1.5"],
    ["quantity", "0"],
    ["unit_cost", "abc"],
    ["sell_price", "12.345"],
    ["service_contact_phone", "911"],
  ])("refuses a bad %s (%s)", (key, value) => {
    const result = equipmentCsvRowSchema.safeParse({
      ...BLANK,
      tag: "WIC-1",
      [key]: value,
    });
    expect(result.success).toBe(false);
  });
});

describe("importEquipmentRowsSchema", () => {
  it("refuses more than 500 rows", () => {
    const rows = Array.from({ length: 501 }, () => ({ ...BLANK, tag: "T" }));
    expect(importEquipmentRowsSchema.safeParse(rows).success).toBe(false);
  });

  it("refuses an empty list", () => {
    expect(importEquipmentRowsSchema.safeParse([]).success).toBe(false);
  });
});
