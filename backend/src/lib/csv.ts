// FR-RPT: turns a list of rows into a CSV string for the report-export
// endpoints. Each column gets its own accessor rather than a bare key so the
// caller can derive a cell (e.g. a nested relation's field) instead of being
// limited to a direct property.
export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | boolean | null | undefined;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => escapeCsvCell(c.header)).join(",")];
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCsvCell(c.value(row))).join(","));
  }
  return lines.join("\r\n");
}

// Minimal, dependency-free CSV parser (RFC 4180-ish), used by the employee
// import. Written in-house rather than taking a library dependency: every
// xlsx/exceljs-style package available at the time this was built either
// ships an unpatched high-severity CVE (SheetJS's npm-published "xlsx" has
// known prototype-pollution/ReDoS issues it never patched on the registry;
// "exceljs" pulls in "unzipper", which has an unpatched Zip Slip CVE) — not
// something to add to a security-posture tool's own dependency tree. CSV is
// one of the two formats the SRS itself names for imports (Section 14.21:
// "Template file (.xlsx or .csv, UTF-8)"), so this covers that without a
// binary parser.
export function parseCsv(text: string): string[][] {
  // Strip a UTF-8 BOM — Excel adds one when you "Save As" CSV UTF-8 on Windows.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r") {
      // skip — \n (or end of input) ends the row either way
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Drop fully-blank lines (trailing newline, stray blank row in the sheet).
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}
