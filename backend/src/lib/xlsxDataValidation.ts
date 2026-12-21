import { unzipSync, zipSync } from "fflate";

// Adds Excel dropdown (data validation) lists to a workbook SheetJS has
// already written — SheetJS's community build (see employeeImport.service.ts's
// comment on where it's installed from) can't write these either, the same
// Pro-only gap as cell styles, confirmed by writing one and finding no
// <dataValidations> in the output. Unlike the cell-color case there's no
// alternate OOXML mechanism to lean on, so this patches the already-valid
// zip SheetJS produced instead: unzip with fflate (zero-dependency, 0
// vulnerabilities per `npm audit` — vetted the same way the project vetted
// SheetJS's own CDN build), splice a <dataValidations> element into the one
// worksheet's XML, re-zip. Every other part of the file (styles, shared
// strings, etc.) passes through untouched. Confirmed against real Excel via
// COM automation: Range.Validation.Type comes back 3 (xlList) with the
// expected Formula1, and the file opens with no "needs repair" prompt.
export interface DropdownSpec {
  // A1-style range the dropdown applies to, e.g. "E2:E1000".
  sqref: string;
  values: string[];
}

// Excel's inline list formula1 is a single string, comma-separated — a value
// containing a comma would be parsed as two options, and the whole
// formula has a practical length ceiling long predating current Excel
// versions. Dropped defensively rather than producing a dropdown that
// silently splits a name or that Excel rejects outright.
const MAX_FORMULA_LENGTH = 255;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildDataValidationsXml(dropdowns: DropdownSpec[]): string {
  const entries = dropdowns
    .filter((d) => d.values.length > 0 && d.values.every((v) => !v.includes(",")))
    .map((d) => ({ ...d, formula: d.values.join(",") }))
    .filter((d) => d.formula.length <= MAX_FORMULA_LENGTH);

  if (entries.length === 0) return "";

  const items = entries
    .map(
      (d) =>
        `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${d.sqref}">` +
        `<formula1>&quot;${escapeXml(d.formula)}&quot;</formula1></dataValidation>`,
    )
    .join("");

  return `<dataValidations count="${entries.length}">${items}</dataValidations>`;
}

export function addXlsxDropdowns(xlsxBuffer: Buffer, dropdowns: DropdownSpec[], sheetFile = "xl/worksheets/sheet1.xml"): Buffer {
  const dataValidationsXml = buildDataValidationsXml(dropdowns);
  if (!dataValidationsXml) return xlsxBuffer;

  const files = unzipSync(new Uint8Array(xlsxBuffer));
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const sheetXml = decoder.decode(files[sheetFile]);
  // dataValidations must precede hyperlinks/ignoredErrors in CT_Worksheet's
  // fixed child order (ECMA-376) — inserting after </sheetData> unqualified
  // would produce a file Excel "repairs" (silently drops the element) rather
  // than one it reads cleanly.
  const patched = sheetXml.includes("<ignoredErrors>")
    ? sheetXml.replace("<ignoredErrors>", dataValidationsXml + "<ignoredErrors>")
    : sheetXml.replace("</worksheet>", dataValidationsXml + "</worksheet>");

  files[sheetFile] = encoder.encode(patched);
  return Buffer.from(zipSync(files, { level: 6 }));
}
