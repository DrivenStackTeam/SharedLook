// A small RFC 4180 CSV parser: quoted fields, "" escapes inside quotes,
// commas and line breaks inside quotes, CRLF or LF endings. No library —
// equipment lists are simple files and this stays auditable.

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (ch === "\r") {
      // Part of CRLF; the \n that follows ends the row.
      i += 1;
      continue;
    }
    if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  row.push(field);
  rows.push(row);

  // A file that ends with a newline leaves one empty row behind; empty lines
  // anywhere else are also noise, not data.
  return rows.filter((r) => !r.every((f) => f.trim() === ""));
}

export interface CsvTable {
  /** Header names, trimmed and lower-cased. */
  headers: string[];
  /** One object per data line, keyed by header; missing cells become "". */
  rows: Record<string, string>[];
}

export function parseCsvTable(text: string): CsvTable {
  const lines = parseCsv(text);
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = lines[0].map((h) => h.trim().toLowerCase());
  const rows = lines.slice(1).map((line) => {
    const row: Record<string, string> = {};
    headers.forEach((header, i) => {
      if (header !== "") row[header] = line[i] ?? "";
    });
    return row;
  });
  return { headers, rows };
}
