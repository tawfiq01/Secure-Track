import { createHash } from "node:crypto";
import * as XLSX from "xlsx";
import { ImportMode, ImportStatus, Prisma } from "@prisma/client";
import type { SupportStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { nextCode } from "../../lib/codeSequence.js";
import { parseCsv } from "../../lib/csv.js";
import { addXlsxDropdowns } from "../../lib/xlsxDataValidation.js";
import type { Actor } from "../../lib/actor.js";

// Same dispatch as employeeImport.service.ts: .csv through the
// dependency-free parseCsv, anything else (.xlsx/.xls/.xlsm) through
// SheetJS's own CDN-distributed build (see package.json's "xlsx" dependency).
function parseUploadedWorkbook(fileName: string, fileBuffer: Buffer): string[][] {
  if (fileName.toLowerCase().endsWith(".csv")) {
    return parseCsv(fileBuffer.toString("utf-8"));
  }
  const workbook = XLSX.read(fileBuffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];
  const sheet = workbook.Sheets[sheetName]!;
  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "" });
  return rows.filter((row) => row.some((cell) => String(cell ?? "").trim() !== ""));
}

const MODULE_CODE = "FR-IMP";
const IMPORT_TYPE = "Technology";

// Same reasoning as employeeImport.service.ts's MAX_ROWS: commit runs
// synchronously inside one HTTP request, so this is deliberately
// conservative rather than FR-IMP's own 20,000-row figure.
const MAX_ROWS = 5000;

const SUPPORT_STATUS_VALUES: SupportStatus[] = ["Supported", "Maintenance", "Deprecated", "EndOfSupport"];

// One row is a Technology, optionally carrying one of its Versions. A row
// with no "Version Label" only creates/updates the Technology itself
// (name/category/vendor/description); a row with a Version Label also
// creates/updates that one TechnologyVersion. Several rows can share the
// same Name+Category to add more than one version for the same technology.
const HEADER_MAP: Record<string, keyof RawRow> = {
  name: "name",
  category: "category",
  vendor: "vendor",
  description: "description",
  "version label": "versionLabel",
  "support status": "supportStatus",
  "release date": "releaseDate",
  "end of support date": "endOfSupportDate",
  "is recommended": "isRecommended",
  notes: "notes",
};
const REQUIRED_HEADERS = Object.keys(HEADER_MAP);

interface RawRow {
  name: string;
  category: string;
  vendor: string;
  description: string;
  versionLabel: string;
  supportStatus: string;
  releaseDate: string;
  endOfSupportDate: string;
  isRecommended: string;
  notes: string;
}

export interface RowErrorInput {
  rowNumber: number;
  columnName?: string;
  errorCode: string;
  errorMessage: string;
  rawValue?: string;
}

// What gets persisted in ImportJob.payload between preview and commit.
interface ValidatedRow {
  rowNumber: number;
  name: string;
  category: string;
  vendor: string | null;
  description: string | null;
  versionLabel: string | null;
  supportStatus: SupportStatus | null;
  releaseDate: string | null; // ISO date, date-only
  endOfSupportDate: string | null;
  isRecommended: boolean | null;
  notes: string | null;
}

const COLUMN_HEADERS = [
  "Name",
  "Category",
  "Vendor",
  "Description",
  "Version Label",
  "Support Status",
  "Release Date",
  "End Of Support Date",
  "Is Recommended",
  "Notes",
];

// Mandatory columns (REQUIRED errors in validateRows below if left blank).
// Highlighted red in the .xlsx template's header row — see the `[Red]@`
// comment on buildImportTemplate for how.
const MANDATORY_COLUMNS = ["Name", "Category"];

// Two obviously-fake demo rows (an unmistakably placeholder "Name") showing
// the expected format — including the "same Name+Category, second row only
// adds a Version" pattern: the second row leaves Vendor/Description blank
// since the first row already set them for this Technology.
const DEMO_ROWS: string[][] = [
  [
    "Example Technology",
    "Tool",
    "Example Vendor",
    "Example description of this technology",
    "1.0",
    "Supported",
    "2024-01-01",
    "",
    "Yes",
    "Example notes for this version",
  ],
  ["Example Technology", "Tool", "", "", "2.0", "Maintenance", "2025-01-01", "", "No", ""],
];

function csvLine(cells: string[]): string {
  return cells
    .map((cell) => (/[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
    .join(",");
}

// Category's dropdown (xlsx only) is a live snapshot of TechnologyCategory
// at the moment the template is downloaded, same caveat as Employee
// Import's Role dropdown — a category added afterwards isn't in that
// snapshot until it's downloaded again, but the upload itself still
// validates Category against the live lookup either way. Support Status and
// Is Recommended are static (the SupportStatus enum doesn't change at
// runtime, unlike the two lookup tables).
export async function buildImportTemplate(format: "csv" | "xlsx"): Promise<{
  buffer: Buffer;
  contentType: string;
  fileName: string;
}> {
  if (format === "csv") {
    const lines = [COLUMN_HEADERS, ...DEMO_ROWS].map(csvLine);
    return {
      buffer: Buffer.from(lines.join("\r\n") + "\r\n", "utf-8"),
      contentType: "text/csv; charset=utf-8",
      fileName: "technology-import-template.csv",
    };
  }
  const sheet = XLSX.utils.aoa_to_sheet([COLUMN_HEADERS, ...DEMO_ROWS]);
  // SheetJS's community build can't write cell styles (font/fill color —
  // that's Pro-only); a custom number format's bracketed color directive
  // ("[Red]@", "@" being the text placeholder) is a different, older OOXML
  // mechanism that IS written and respected — confirmed by opening a
  // generated file in actual Excel and exporting it to PDF, which showed
  // the header text in red. Excel-only: CSV is plain text and can't carry
  // color, so the CSV template's headers are unstyled.
  for (const column of MANDATORY_COLUMNS) {
    const colIndex = COLUMN_HEADERS.indexOf(column);
    const cell = sheet[XLSX.utils.encode_cell({ r: 0, c: colIndex })];
    if (cell) cell.z = "[Red]@";
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Technologies");
  let buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;

  const categories = await prisma.technologyCategory.findMany({ where: { isArchived: false }, orderBy: { name: "asc" } });
  const categoryColumn = XLSX.utils.encode_col(COLUMN_HEADERS.indexOf("Category"));
  const supportStatusColumn = XLSX.utils.encode_col(COLUMN_HEADERS.indexOf("Support Status"));
  const isRecommendedColumn = XLSX.utils.encode_col(COLUMN_HEADERS.indexOf("Is Recommended"));
  buffer = addXlsxDropdowns(buffer, [
    { sqref: `${categoryColumn}2:${categoryColumn}1000`, values: categories.map((c) => c.name) },
    { sqref: `${supportStatusColumn}2:${supportStatusColumn}1000`, values: [...SUPPORT_STATUS_VALUES] },
    { sqref: `${isRecommendedColumn}2:${isRecommendedColumn}1000`, values: ["Yes", "No"] },
  ]);

  return {
    buffer,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    fileName: "technology-import-template.xlsx",
  };
}

function omitPayload<T extends { payload?: unknown }>(job: T): Omit<T, "payload"> {
  const { payload: _payload, ...rest } = job;
  return rest;
}

function parseHeader(headerRow: string[]): { indexOf: Record<keyof RawRow, number>; missing: string[] } {
  const normalized = headerRow.map((h) => h.trim().toLowerCase());
  const indexOf = {} as Record<keyof RawRow, number>;
  const missing: string[] = [];

  for (const header of REQUIRED_HEADERS) {
    const field = HEADER_MAP[header];
    const idx = normalized.indexOf(header);
    if (idx === -1) {
      missing.push(header);
    } else {
      indexOf[field] = idx;
    }
  }

  return { indexOf, missing };
}

function matchSupportStatus(value: string): SupportStatus | null {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "");
  return SUPPORT_STATUS_VALUES.find((s) => s.toLowerCase() === normalized) ?? null;
}

function matchBoolean(value: string): boolean | null {
  const normalized = value.trim().toLowerCase();
  if (["yes", "y", "true", "1"].includes(normalized)) return true;
  if (["no", "n", "false", "0"].includes(normalized)) return false;
  return null;
}

// FR-IMP-002: validate every row, show counts and reasons, save nothing yet.
async function validateRows(
  dataRows: string[][],
  indexOf: Record<keyof RawRow, number>,
): Promise<{ validated: ValidatedRow[]; errors: RowErrorInput[] }> {
  const errors: RowErrorInput[] = [];
  const validated: ValidatedRow[] = [];

  // Same BR-009 lookup technologies.service.ts's createTechnology validates
  // "Category" against — a category added in Configuration is immediately
  // usable here, same as createTechnology itself.
  const categories = await prisma.technologyCategory.findMany({ where: { isArchived: false } });
  const categoryNames = new Set(categories.map((c) => c.name.toLowerCase()));

  const seenKeys = new Set<string>();

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2; // header is row 1
    const cells = dataRows[i];
    const get = (field: keyof RawRow) => (cells[indexOf[field]] ?? "").trim();

    const name = get("name");
    const category = get("category");
    const vendor = get("vendor");
    const description = get("description");
    const versionLabel = get("versionLabel");
    const supportStatusRaw = get("supportStatus");
    const releaseDateRaw = get("releaseDate");
    const endOfSupportDateRaw = get("endOfSupportDate");
    const isRecommendedRaw = get("isRecommended");
    const notes = get("notes");

    let rowHasError = false;
    const addError = (columnName: string, errorCode: string, errorMessage: string, rawValue?: string) => {
      rowHasError = true;
      errors.push({ rowNumber, columnName, errorCode, errorMessage, rawValue });
    };
    const checkLength = (columnName: string, value: string, limit: number) => {
      if (value.length > limit) {
        addError(columnName, "TOOLONG", `${columnName} must be at most ${limit} characters`, value);
      }
    };
    // Support Status/Release Date/End Of Support Date/Is Recommended/Notes
    // are all TechnologyVersion fields — meaningless without a Version Label
    // on the same row, so flag them rather than silently discard them.
    const requireVersionLabel = (columnName: string, rawValue: string) => {
      if (!versionLabel) {
        addError(columnName, "NOVERSION", `${columnName} requires a Version Label on the same row`, rawValue);
      }
    };

    if (!name) {
      addError("Name", "REQUIRED", "Name is required");
    } else {
      checkLength("Name", name, 120);
    }

    if (!category) {
      addError("Category", "REQUIRED", "Category is required");
    } else if (category.length > 40) {
      addError("Category", "TOOLONG", "Category must be at most 40 characters", category);
    } else if (!categoryNames.has(category.toLowerCase())) {
      addError("Category", "BADCATEGORY", "Category must be one of the configured technology categories", category);
    }

    if (vendor) checkLength("Vendor", vendor, 120);
    if (description) checkLength("Description", description, 1000);
    if (versionLabel) checkLength("Version Label", versionLabel, 40);
    if (notes) {
      checkLength("Notes", notes, 1000);
      requireVersionLabel("Notes", notes);
    }

    let supportStatus: SupportStatus | null = null;
    if (supportStatusRaw) {
      requireVersionLabel("Support Status", supportStatusRaw);
      supportStatus = matchSupportStatus(supportStatusRaw);
      if (!supportStatus) {
        addError(
          "Support Status",
          "BADSTATUS",
          "Support Status must be one of Supported, Maintenance, Deprecated, EndOfSupport",
          supportStatusRaw,
        );
      }
    }

    let releaseDate: string | null = null;
    if (releaseDateRaw) {
      requireVersionLabel("Release Date", releaseDateRaw);
      const parsed = new Date(releaseDateRaw);
      if (Number.isNaN(parsed.getTime())) {
        addError("Release Date", "BADDATE", "Release Date is not a valid date", releaseDateRaw);
      } else {
        releaseDate = parsed.toISOString();
      }
    }

    let endOfSupportDate: string | null = null;
    if (endOfSupportDateRaw) {
      requireVersionLabel("End Of Support Date", endOfSupportDateRaw);
      const parsed = new Date(endOfSupportDateRaw);
      if (Number.isNaN(parsed.getTime())) {
        addError("End Of Support Date", "BADDATE", "End Of Support Date is not a valid date", endOfSupportDateRaw);
      } else {
        endOfSupportDate = parsed.toISOString();
      }
    }

    let isRecommended: boolean | null = null;
    if (isRecommendedRaw) {
      requireVersionLabel("Is Recommended", isRecommendedRaw);
      isRecommended = matchBoolean(isRecommendedRaw);
      if (isRecommended === null) {
        addError("Is Recommended", "BADBOOL", "Is Recommended must be Yes/No (or True/False, 1/0)", isRecommendedRaw);
      }
    }

    if (name && category) {
      const key = `${name.toLowerCase()}|${category.toLowerCase()}|${versionLabel.toLowerCase()}`;
      if (seenKeys.has(key)) {
        addError(
          "Name",
          "DUPFILE",
          versionLabel
            ? "Duplicate Name + Category + Version Label within this file"
            : "Duplicate Name + Category (with no Version Label) within this file",
          name,
        );
      }
      seenKeys.add(key);
    }

    if (rowHasError) continue;

    validated.push({
      rowNumber,
      name,
      category,
      vendor: vendor || null,
      description: description || null,
      versionLabel: versionLabel || null,
      supportStatus,
      releaseDate,
      endOfSupportDate,
      isRecommended,
      notes: notes || null,
    });
  }

  return { validated, errors };
}

export async function startTechnologyImport(
  input: { fileName: string; fileBuffer: Buffer; mode: ImportMode },
  actor: Actor,
) {
  const rows = parseUploadedWorkbook(input.fileName, input.fileBuffer);
  if (rows.length === 0) {
    throw Errors.importFileInvalid("The file is empty");
  }

  const { indexOf, missing } = parseHeader(rows[0]);
  if (missing.length > 0) {
    throw Errors.importFileInvalid(`Missing required column(s): ${missing.join(", ")}`);
  }

  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    throw Errors.importFileInvalid("The file has a header row but no data rows");
  }
  if (dataRows.length > MAX_ROWS) {
    throw Errors.importFileInvalid(`This file has ${dataRows.length} rows; the limit is ${MAX_ROWS}`);
  }

  const { validated, errors } = await validateRows(dataRows, indexOf);

  const fileSha256 = createHash("sha256").update(input.fileBuffer).digest("hex");
  const now = new Date();
  const yyyymmdd = Number(
    `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`,
  );

  const rejectedUpfront = input.mode === ImportMode.AllOrNothing && errors.length > 0;

  const job = await prisma.$transaction(async (tx) => {
    const batchCode = await nextCode(tx, "IMP", yyyymmdd);

    const created = await tx.importJob.create({
      data: {
        batchCode,
        importType: IMPORT_TYPE,
        mode: input.mode,
        fileName: input.fileName,
        fileSha256,
        status: rejectedUpfront ? ImportStatus.Rejected : ImportStatus.Preview,
        totalRows: dataRows.length,
        validRows: validated.length,
        errorRows: errors.length,
        startedBy: actor.id,
        finishedAt: rejectedUpfront ? now : undefined,
        payload: rejectedUpfront ? undefined : (validated as unknown as object),
        errors: {
          create: errors.map((e) => ({
            rowNumber: e.rowNumber,
            columnName: e.columnName,
            errorCode: e.errorCode,
            errorMessage: e.errorMessage,
            rawValue: e.rawValue,
            createdBy: actor.id,
          })),
        },
      },
      include: { errors: { orderBy: { rowNumber: "asc" } } },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Import",
        recordType: "ImportJob",
        recordId: created.id,
        newValue: { batchCode, status: created.status, totalRows: created.totalRows, errorRows: created.errorRows },
      },
      tx,
    );

    return created;
  });

  return omitPayload(job);
}

export async function listTechnologyImports() {
  return prisma.importJob.findMany({
    where: { importType: IMPORT_TYPE },
    orderBy: { startedAt: "desc" },
    select: {
      id: true,
      batchCode: true,
      mode: true,
      fileName: true,
      status: true,
      totalRows: true,
      validRows: true,
      errorRows: true,
      committedRows: true,
      startedAt: true,
      finishedAt: true,
      starter: { select: { id: true, displayName: true } },
    },
  });
}

export async function getTechnologyImport(id: bigint) {
  const job = await prisma.importJob.findFirst({
    where: { id, importType: IMPORT_TYPE },
    include: { errors: { orderBy: { rowNumber: "asc" } }, starter: { select: { id: true, displayName: true } } },
  });
  if (!job) throw Errors.importJobNotFound();
  return omitPayload(job);
}

// FR-IMP-002/006: commit only after the preview has been confirmed.
//
// A Technology's natural key is (name, category) and a TechnologyVersion's is
// (technology, versionLabel) — both matched case-insensitively, same as
// matchRole()/existingByEmployeeId in employeeImport.service.ts. Unlike that
// module, several rows in one file legitimately share the same Technology
// (one row per version), so create-vs-update is decided live against the DB
// and against a same-commit map (technologyIdByKey), not trusted from a
// preview-time snapshot — the first row for a given Name+Category in the
// batch sets that Technology's Vendor/Description (if given); later rows for
// the same Technology only add/update their own Version.
export async function commitTechnologyImport(id: bigint, actor: Actor) {
  const job = await prisma.importJob.findFirst({ where: { id, importType: IMPORT_TYPE } });
  if (!job) throw Errors.importJobNotFound();
  if (job.status !== ImportStatus.Preview) {
    throw Errors.importJobNotCommittable(`This import is ${job.status}, not awaiting commit`);
  }

  const rows = (job.payload as unknown as ValidatedRow[]) ?? [];

  // Same reasoning as employeeImport.service.ts's commitEmployeeImport: the
  // default 5s interactive-transaction timeout is far too short once there
  // are more than a few dozen rows.
  const transactionTimeoutMs = Math.min(600_000, Math.max(30_000, rows.length * 500));

  const result = await prisma.$transaction(
    async (tx) => {
      const technologyIdByKey = new Map<string, bigint>();

      for (const row of rows) {
        const techKey = `${row.name.toLowerCase()}|${row.category.toLowerCase()}`;
        let technologyId = technologyIdByKey.get(techKey);

        if (!technologyId) {
          const existingTechnology = await tx.technology.findFirst({
            where: {
              name: { equals: row.name, mode: "insensitive" },
              category: { equals: row.category, mode: "insensitive" },
              isArchived: false,
            },
          });

          if (existingTechnology) {
            technologyId = existingTechnology.id;
            await tx.technology.update({
              where: { id: existingTechnology.id },
              data: {
                ...(row.vendor ? { vendor: row.vendor } : {}),
                ...(row.description ? { description: row.description } : {}),
                updatedBy: actor.id,
              },
            });
          } else {
            const created = await tx.technology.create({
              data: {
                name: row.name,
                category: row.category,
                vendor: row.vendor ?? undefined,
                description: row.description ?? undefined,
                createdBy: actor.id,
              },
            });
            technologyId = created.id;
          }
          technologyIdByKey.set(techKey, technologyId);

          await writeAuditLog(
            {
              userId: actor.id,
              userName: actor.username,
              moduleCode: MODULE_CODE,
              action: "Import",
              recordType: "Technology",
              recordId: technologyId,
              newValue: { name: row.name, category: row.category, batchCode: job.batchCode },
            },
            tx,
          );
        }

        if (!row.versionLabel) continue;

        const existingVersion = await tx.technologyVersion.findFirst({
          where: { technologyId, versionLabel: { equals: row.versionLabel, mode: "insensitive" }, isArchived: false },
        });

        let versionId: bigint;
        if (existingVersion) {
          versionId = existingVersion.id;
          await tx.technologyVersion.update({
            where: { id: existingVersion.id },
            data: {
              ...(row.supportStatus ? { supportStatus: row.supportStatus } : {}),
              ...(row.releaseDate ? { releaseDate: new Date(row.releaseDate) } : {}),
              ...(row.endOfSupportDate ? { endOfSupportDate: new Date(row.endOfSupportDate) } : {}),
              ...(row.isRecommended !== null ? { isRecommended: row.isRecommended } : {}),
              ...(row.notes ? { notes: row.notes } : {}),
              updatedBy: actor.id,
            },
          });
        } else {
          const createdVersion = await tx.technologyVersion.create({
            data: {
              technologyId,
              versionLabel: row.versionLabel,
              supportStatus: row.supportStatus ?? undefined,
              releaseDate: row.releaseDate ? new Date(row.releaseDate) : undefined,
              endOfSupportDate: row.endOfSupportDate ? new Date(row.endOfSupportDate) : undefined,
              isRecommended: row.isRecommended ?? undefined,
              notes: row.notes ?? undefined,
              createdBy: actor.id,
            },
          });
          versionId = createdVersion.id;
        }

        await writeAuditLog(
          {
            userId: actor.id,
            userName: actor.username,
            moduleCode: MODULE_CODE,
            action: "Import",
            recordType: "TechnologyVersion",
            recordId: versionId,
            newValue: { versionLabel: row.versionLabel, batchCode: job.batchCode },
          },
          tx,
        );
      }

      const committedRows = rows.length;
      return tx.importJob.update({
        where: { id: job.id },
        data: {
          status: job.errorRows > 0 ? ImportStatus.CompletedWithErrors : ImportStatus.Completed,
          committedRows,
          finishedAt: new Date(),
          payload: Prisma.DbNull,
        },
        include: { errors: { orderBy: { rowNumber: "asc" } } },
      });
    },
    { timeout: transactionTimeoutMs, maxWait: 10_000 },
  );

  return omitPayload(result);
}

export async function discardTechnologyImport(id: bigint, actor: Actor) {
  const job = await prisma.importJob.findFirst({ where: { id, importType: IMPORT_TYPE } });
  if (!job) throw Errors.importJobNotFound();
  if (job.status !== ImportStatus.Preview) {
    throw Errors.importJobNotCommittable(`This import is ${job.status}, not awaiting commit`);
  }

  const discarded = await prisma.importJob.update({
    where: { id: job.id },
    data: { status: ImportStatus.Rejected, payload: Prisma.DbNull, finishedAt: new Date() },
  });
  return omitPayload(discarded);
}
