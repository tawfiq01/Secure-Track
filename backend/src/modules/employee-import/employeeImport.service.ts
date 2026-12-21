import { createHash } from "node:crypto";
import * as XLSX from "xlsx";
import { ImportMode, ImportStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { nextCode } from "../../lib/codeSequence.js";
import { parseCsv } from "../../lib/csv.js";
import { addXlsxDropdowns } from "../../lib/xlsxDataValidation.js";
import { hashPassword, validatePasswordPolicy } from "../auth/password.js";
import type { Actor } from "../../lib/actor.js";

// .xlsx/.xls/.xlsm go through SheetJS, installed from https://cdn.sheetjs.com
// (not the npm registry — see package.json's "xlsx" dependency and the note
// in lib/csv.ts for why: the npm-published build has unpatched CVEs that
// SheetJS only fixes via this CDN tarball now). .csv still goes through the
// dependency-free parseCsv, unchanged.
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
const IMPORT_TYPE = "Employee";

// FR-IMP's own stated cap is 20,000 rows / 10 MB (Section 14.21), but that
// assumes a background job runner — this commit runs synchronously inside
// one HTTP request/response, so the cap here is deliberately lower. 5,000
// rows is far beyond any one HR import batch this app has seen in practice;
// revisit only if a real import needs more.
const MAX_ROWS = 5000;

// Column header -> logical field. Matched case-insensitively, trimmed.
// This is the exact header row the business specified.
const HEADER_MAP: Record<string, keyof RawRow> = {
  "employee id": "employeeId",
  name: "name",
  email: "email",
  password: "password",
  role: "role",
  team: "team",
  department: "department",
  division: "division",
  "reporting manager employee id": "reportingManagerEmployeeId",
  designation: "designation",
  grade: "grade",
};
const REQUIRED_HEADERS = Object.keys(HEADER_MAP);

interface RawRow {
  employeeId: string;
  name: string;
  email: string;
  password: string;
  role: string;
  team: string;
  department: string;
  division: string;
  reportingManagerEmployeeId: string;
  designation: string;
  grade: string;
}

export interface RowErrorInput {
  rowNumber: number;
  columnName?: string;
  errorCode: string;
  errorMessage: string;
  rawValue?: string;
}

// What gets persisted in ImportJob.payload between preview and commit — note
// passwordHash, never a plaintext password (BR-033).
interface ValidatedRow {
  rowNumber: number;
  employeeId: string;
  name: string;
  email: string;
  passwordHash: string | null; // null = existing employee, password unchanged
  roleId: string;
  team: string | null;
  department: string | null;
  division: string | null;
  reportingManagerEmployeeId: string | null;
  designation: string | null;
  grade: string | null;
  isNew: boolean;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// FR-IMP-001: a downloadable template, properly cased (REQUIRED_HEADERS above
// is lowercased for matching).
const COLUMN_HEADERS = [
  "Employee ID",
  "Name",
  "Email",
  "Password",
  "Role",
  "Team",
  "Department",
  "Division",
  "Reporting Manager Employee ID",
  "Designation",
  "Grade",
];

// Mandatory columns (REQUIRED errors in validateRows below if left blank —
// Password is required only for a brand-new Employee ID, but the template
// has no way to know in advance which rows that'll be, so it's marked
// mandatory here too). Highlighted red in the .xlsx template's header row
// — see the `[Red]@` comment on buildImportTemplate for how, given there's
// no literal "required" column of its own to mark.
const MANDATORY_COLUMNS = ["Employee ID", "Name", "Email", "Password", "Role"];

// Two obviously-fake demo rows (an "Employee ID"/"Name" nobody would mistake
// for a real hire) showing the expected format, including Reporting Manager
// Employee ID pointing at the other demo row's own Employee ID (a forward
// reference within the same file, same as a real manager/report pair). Both
// still have to pass validation (a valid email, a password meeting the
// policy) so they're a correct example, not just illustrative text — the
// upload form's own "If a row has an error" / history still make it obvious
// if someone uploads the template unedited.
const DEMO_ROWS: string[][] = [
  [
    "EMP-DEMO-001",
    "Jane Demo",
    "jane.demo@example.com",
    "DemoPass#2026!",
    "Employee",
    "Engineering",
    "IT",
    "Technology",
    "",
    "Software Engineer",
    "L3",
  ],
  [
    "EMP-DEMO-002",
    "John Sample",
    "john.sample@example.com",
    "DemoPass#2026!",
    "Employee",
    "Engineering",
    "IT",
    "Technology",
    "EMP-DEMO-001",
    "Senior Software Engineer",
    "L4",
  ],
];

function csvLine(cells: string[]): string {
  return cells
    .map((cell) => (/[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
    .join(",");
}

// The Role column's dropdown (xlsx only) is a live snapshot of the Role
// table at the moment the template is downloaded — a role added in
// Configuration → Roles afterwards simply isn't in that snapshot until the
// template is downloaded again; the upload itself still validates Role
// against the live table either way (matchRole, above), so this is a
// convenience for filling the sheet in Excel, not a second source of truth.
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
      fileName: "employee-import-template.csv",
    };
  }
  const sheet = XLSX.utils.aoa_to_sheet([COLUMN_HEADERS, ...DEMO_ROWS]);
  // SheetJS's community build (see the top-of-file comment on where it's
  // installed from) can't write cell styles (font/fill color) — that's a
  // Pro-only feature; setting cell.s here has no effect on the written
  // file. A custom number format's bracketed color directive (e.g.
  // "[Red]@", "@" being the text placeholder) is a different, older OOXML
  // mechanism that IS written and respected: confirmed by opening a
  // generated file in actual Excel and exporting it to PDF, which showed
  // the header text in red. This is Excel-only — CSV is plain text and has
  // no way to carry color, so the CSV template's headers are unstyled.
  for (const column of MANDATORY_COLUMNS) {
    const colIndex = COLUMN_HEADERS.indexOf(column);
    const cell = sheet[XLSX.utils.encode_cell({ r: 0, c: colIndex })];
    if (cell) cell.z = "[Red]@";
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Employees");
  let buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;

  const roles = await prisma.role.findMany({ where: { isArchived: false }, orderBy: { name: "asc" } });
  const roleColumn = XLSX.utils.encode_col(COLUMN_HEADERS.indexOf("Role"));
  buffer = addXlsxDropdowns(buffer, [
    { sqref: `${roleColumn}2:${roleColumn}1000`, values: roles.map((r) => r.name) },
  ]);

  return {
    buffer,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    fileName: "employee-import-template.xlsx",
  };
}

// `payload` carries argon2 hashes between preview and commit — never worth
// shipping to the browser (it's not shown anywhere, and a hash sitting in a
// network response is still a hash that didn't need to leave the server).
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

async function matchRole(roleInput: string) {
  const trimmed = roleInput.trim();
  if (!trimmed) return null;
  return prisma.role.findFirst({
    where: {
      isArchived: false,
      OR: [{ name: { equals: trimmed, mode: "insensitive" } }, { code: { equals: trimmed, mode: "insensitive" } }],
    },
  });
}

// FR-IMP-002: validate every row, show counts and reasons, save nothing yet.
async function validateRows(
  dataRows: string[][],
  indexOf: Record<keyof RawRow, number>,
): Promise<{ validated: ValidatedRow[]; errors: RowErrorInput[] }> {
  const errors: RowErrorInput[] = [];
  const validated: ValidatedRow[] = [];

  const seenEmployeeIds = new Set<string>();
  const seenEmails = new Set<string>();
  const fileEmployeeIds = new Set(
    dataRows.map((r) => r[indexOf.employeeId]?.trim()).filter((v): v is string => !!v),
  );

  // Existing (non-archived) employees, keyed by employeeId / email, so a row
  // can be validated as an update against what's already in the database.
  const existingUsers = await prisma.user.findMany({ where: { isArchived: false } });
  const existingByEmployeeId = new Map(
    existingUsers.filter((u) => u.employeeId).map((u) => [u.employeeId as string, u]),
  );
  const existingByEmail = new Map(existingUsers.map((u) => [u.email.toLowerCase(), u]));

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2; // header is row 1 (FR-IMP's own convention)
    const cells = dataRows[i];
    const get = (field: keyof RawRow) => (cells[indexOf[field]] ?? "").trim();

    const employeeId = get("employeeId");
    const name = get("name");
    const email = get("email");
    const password = get("password");
    const role = get("role");
    const team = get("team");
    const department = get("department");
    const division = get("division");
    const reportingManagerEmployeeId = get("reportingManagerEmployeeId");
    const designation = get("designation");
    const grade = get("grade");

    let rowHasError = false;
    const addError = (columnName: string, errorCode: string, errorMessage: string, rawValue?: string) => {
      rowHasError = true;
      errors.push({ rowNumber, columnName, errorCode, errorMessage, rawValue });
    };
    // Catches a value too long for its DB column (e.g. a "Grade" of
    // "Executive Vice President" against what was once VARCHAR(20)) as a
    // clean, per-row validation error instead of a Postgres error that
    // aborts the whole commit transaction — including every other, valid
    // row in the same batch.
    const checkLength = (columnName: string, value: string, limit: number) => {
      if (value.length > limit) {
        addError(columnName, "TOOLONG", `${columnName} must be at most ${limit} characters`, value);
      }
    };

    if (!employeeId) {
      addError("Employee ID", "REQUIRED", "Employee ID is required");
    } else if (employeeId.length > 30) {
      addError("Employee ID", "TOOLONG", "Employee ID must be at most 30 characters", employeeId);
    } else if (seenEmployeeIds.has(employeeId.toLowerCase())) {
      addError("Employee ID", "DUPFILE", "Duplicate Employee ID within this file", employeeId);
    }
    if (employeeId) seenEmployeeIds.add(employeeId.toLowerCase());

    if (!name) addError("Name", "REQUIRED", "Name is required");
    if (name.length > 120) addError("Name", "TOOLONG", "Name must be at most 120 characters", name);

    if (!email) {
      addError("Email", "REQUIRED", "Email is required");
    } else if (!EMAIL_PATTERN.test(email)) {
      addError("Email", "BADEMAIL", "Email is not a valid address", email);
    } else if (seenEmails.has(email.toLowerCase())) {
      addError("Email", "DUPFILE", "Duplicate Email within this file", email);
    } else {
      checkLength("Email", email, 255);
    }
    if (email) seenEmails.add(email.toLowerCase());

    const existing = employeeId ? existingByEmployeeId.get(employeeId) : undefined;
    if (email && !existing) {
      const emailOwner = existingByEmail.get(email.toLowerCase());
      if (emailOwner && emailOwner.employeeId !== employeeId) {
        addError("Email", "DUPLICATE", "This email already belongs to another employee", email);
      }
      // username is derived from the part before "@" only when creating a
      // new account (users.service.ts's convention) — it must itself fit
      // the username column.
      const derivedUsername = email.split("@")[0]!.trim();
      if (derivedUsername.length > 60) {
        addError(
          "Email",
          "TOOLONG",
          "The part of the email before @ must be at most 60 characters (it becomes the username)",
          email,
        );
      }
    }

    if (team) checkLength("Team", team, 100);
    if (department) checkLength("Department", department, 100);
    if (division) checkLength("Division", division, 100);
    if (designation) checkLength("Designation", designation, 100);
    if (grade) checkLength("Grade", grade, 100);

    let passwordHash: string | null = null;
    if (!existing) {
      // New employee: a password is required to create the account.
      if (!password) {
        addError("Password", "REQUIRED", "Password is required for a new employee");
      } else {
        const policyError = validatePasswordPolicy(password);
        if (policyError) {
          addError("Password", "BADPWD", policyError); // rawValue omitted — never log a password (BR-033)
        } else {
          passwordHash = await hashPassword(password);
        }
      }
    } else if (password) {
      // Existing employee, password re-supplied: treat as a reset.
      const policyError = validatePasswordPolicy(password);
      if (policyError) {
        addError("Password", "BADPWD", policyError);
      } else {
        passwordHash = await hashPassword(password);
      }
    }

    let roleId: string | null = null;
    if (!role) {
      addError("Role", "REQUIRED", "Role is required");
    } else {
      const matched = await matchRole(role);
      if (!matched) {
        addError("Role", "BADROLE", "Role does not match any configured role", role);
      } else {
        roleId = matched.id.toString();
      }
    }

    if (reportingManagerEmployeeId) {
      if (reportingManagerEmployeeId === employeeId) {
        addError(
          "Reporting Manager Employee ID",
          "BADMGR",
          "An employee cannot be their own reporting manager",
          reportingManagerEmployeeId,
        );
      } else if (
        !fileEmployeeIds.has(reportingManagerEmployeeId) &&
        !existingByEmployeeId.has(reportingManagerEmployeeId)
      ) {
        addError(
          "Reporting Manager Employee ID",
          "BADMGR",
          "Reporting Manager Employee ID does not match any employee in this file or already on file",
          reportingManagerEmployeeId,
        );
      }
    }

    if (rowHasError) continue;

    validated.push({
      rowNumber,
      employeeId,
      name,
      email,
      passwordHash,
      roleId: roleId!,
      team: team || null,
      department: department || null,
      division: division || null,
      reportingManagerEmployeeId: reportingManagerEmployeeId || null,
      designation: designation || null,
      grade: grade || null,
      isNew: !existing,
    });
  }

  return { validated, errors };
}

export async function startEmployeeImport(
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

export async function listEmployeeImports() {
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

export async function getEmployeeImport(id: bigint) {
  const job = await prisma.importJob.findFirst({
    where: { id, importType: IMPORT_TYPE },
    include: { errors: { orderBy: { rowNumber: "asc" } }, starter: { select: { id: true, displayName: true } } },
  });
  if (!job) throw Errors.importJobNotFound();
  return omitPayload(job);
}

// FR-IMP-002/006: commit only after the preview has been confirmed. Discards
// the stored payload either way — a hash shouldn't linger once it's been
// written to the user it belongs to (or discarded without being used).
export async function commitEmployeeImport(id: bigint, actor: Actor) {
  const job = await prisma.importJob.findFirst({ where: { id, importType: IMPORT_TYPE } });
  if (!job) throw Errors.importJobNotFound();
  if (job.status !== ImportStatus.Preview) {
    throw Errors.importJobNotCommittable(`This import is ${job.status}, not awaiting commit`);
  }

  const rows = (job.payload as unknown as ValidatedRow[]) ?? [];

  // Prisma's interactive-transaction default timeout is 5s — far too short
  // once there are more than a few dozen rows, since each row does several
  // sequential round trips (user lookup, create/update, role grant, a
  // hash-chained audit entry) and a second pass resolves reporting managers.
  // A batch this size failed with Prisma error P2028 ("transaction not
  // found" — the transaction had already been timed out and closed by the
  // time the code tried to use it) before this was added. Scaled to row
  // count, capped well under MAX_ROWS' worst case.
  const transactionTimeoutMs = Math.min(600_000, Math.max(30_000, rows.length * 500));

  const result = await prisma.$transaction(
    async (tx) => {
      const idByEmployeeId = new Map<string, bigint>();

      for (const row of rows) {
        let user;
        if (row.isNew) {
          const username = row.email.split("@")[0]!.trim().toLowerCase();
          user = await tx.user.create({
            data: {
              username,
              displayName: row.name,
              email: row.email,
              passwordHash: row.passwordHash!,
              employeeId: row.employeeId,
              team: row.team,
              department: row.department,
              division: row.division,
              jobTitle: row.designation,
              grade: row.grade,
              createdBy: actor.id,
            },
          });
        } else {
          const existing = await tx.user.findFirst({ where: { employeeId: row.employeeId, isArchived: false } });
          if (!existing) continue; // defensive: validated at preview time, shouldn't happen
          user = await tx.user.update({
            where: { id: existing.id },
            data: {
              displayName: row.name,
              email: row.email,
              team: row.team,
              department: row.department,
              division: row.division,
              jobTitle: row.designation,
              grade: row.grade,
              updatedBy: actor.id,
              ...(row.passwordHash ? { passwordHash: row.passwordHash, mustChangePassword: true } : {}),
            },
          });
        }

        idByEmployeeId.set(row.employeeId, user.id);

        const existingRole = await tx.userRole.findFirst({ where: { userId: user.id, roleId: BigInt(row.roleId) } });
        if (!existingRole) {
          await tx.userRole.create({ data: { userId: user.id, roleId: BigInt(row.roleId), createdBy: actor.id } });
        }

        await writeAuditLog(
          {
            userId: actor.id,
            userName: actor.username,
            moduleCode: MODULE_CODE,
            action: "Import",
            recordType: "User",
            recordId: user.id,
            newValue: { employeeId: row.employeeId, created: row.isNew, batchCode: job.batchCode },
          },
          tx,
        );
      }

      // Second pass: reporting manager references, now that every row in
      // this batch has a real user id (a manager might appear later in the
      // file than their report).
      for (const row of rows) {
        if (!row.reportingManagerEmployeeId) continue;
        const managerId =
          idByEmployeeId.get(row.reportingManagerEmployeeId) ??
          (await tx.user.findFirst({ where: { employeeId: row.reportingManagerEmployeeId, isArchived: false } }))
            ?.id;
        const userId = idByEmployeeId.get(row.employeeId);
        if (!managerId || !userId) continue; // defensive, same as above
        await tx.user.update({ where: { id: userId }, data: { reportingManagerId: managerId } });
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

// Lets a Preview job be abandoned without committing it — otherwise a
// forgotten upload leaves password hashes sitting in `payload` indefinitely.
export async function discardEmployeeImport(id: bigint, actor: Actor) {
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
