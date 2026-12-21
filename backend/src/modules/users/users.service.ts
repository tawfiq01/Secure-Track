import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { hashPassword, validatePasswordPolicy } from "../auth/password.js";
import { assignUserToRole } from "../roles/roles.service.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "USR";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Same DB-column-length guard as employeeImport.service.ts's checkLength —
// a value too long for its column would otherwise surface as a raw Postgres
// error instead of a clean validation message (see CLAUDE.md's note on the
// `users.grade` VARCHAR(20) incident this mirrors the fix for).
function checkLength(field: string, value: string, limit: number): void {
  if (value.length > limit) {
    throw Errors.invalidValue(`${field} must be at most ${limit} characters`);
  }
}

const USER_SELECT = {
  id: true,
  username: true,
  displayName: true,
  email: true,
  department: true,
  jobTitle: true,
  status: true,
  employeeId: true,
  team: true,
  division: true,
  grade: true,
  reportingManager: { select: { id: true, displayName: true } },
} as const;

// Backs both the employee-directory page and the id-or-name search used by
// every owner/assignee/approver picker in the app — `search` matches the
// numeric id exactly, or username/display name/email/employeeId as a substring.
export async function listUsers(search?: string) {
  const trimmed = search?.trim();
  if (!trimmed) {
    return prisma.user.findMany({
      where: { isArchived: false },
      select: USER_SELECT,
      orderBy: { displayName: "asc" },
    });
  }

  const asId = /^\d+$/.test(trimmed) ? BigInt(trimmed) : undefined;

  return prisma.user.findMany({
    where: {
      isArchived: false,
      OR: [
        ...(asId !== undefined ? [{ id: asId }] : []),
        { username: { contains: trimmed, mode: "insensitive" as const } },
        { displayName: { contains: trimmed, mode: "insensitive" as const } },
        { email: { contains: trimmed, mode: "insensitive" as const } },
        { employeeId: { contains: trimmed, mode: "insensitive" as const } },
      ],
    },
    select: USER_SELECT,
    orderBy: { displayName: "asc" },
  });
}

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  roleId?: string;
  employeeId?: string;
  team?: string;
  department?: string;
  division?: string;
  designation?: string;
  grade?: string;
  reportingManagerId?: string;
}

// A single-employee equivalent of FR-IMP's bulk import (employeeImport.
// service.ts) for adding one person at a time from the Employees page.
// username is derived from the email's local part at creation time only,
// same convention as the bulk importer — it is never touched afterward.
export async function createUser(input: CreateUserInput, actor: Actor) {
  const name = input.name.trim();
  if (!name) throw Errors.requiredField("name");
  checkLength("Name", name, 120);

  const email = input.email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw Errors.invalidValue("Email is not a valid address");
  checkLength("Email", email, 255);
  if (await prisma.user.findFirst({ where: { email } })) throw Errors.duplicate("Email");

  const username = email.split("@")[0]!.trim();
  checkLength("Username (derived from email)", username, 60);
  if (await prisma.user.findFirst({ where: { username } })) throw Errors.duplicate("Username (derived from email)");

  const employeeId = input.employeeId?.trim() || undefined;
  if (employeeId) {
    checkLength("Employee ID", employeeId, 30);
    if (await prisma.user.findFirst({ where: { employeeId } })) throw Errors.duplicate("Employee ID");
  }

  const policyError = validatePasswordPolicy(input.password);
  if (policyError) throw Errors.invalidValue(policyError);

  let reportingManagerId: bigint | undefined;
  if (input.reportingManagerId) {
    const manager = await prisma.user.findFirst({
      where: { id: BigInt(input.reportingManagerId), isArchived: false },
    });
    if (!manager) throw Errors.invalidValue("Reporting manager not found");
    reportingManagerId = manager.id;
  }

  const team = input.team?.trim();
  const department = input.department?.trim();
  const division = input.division?.trim();
  const designation = input.designation?.trim();
  const grade = input.grade?.trim();
  if (team) checkLength("Team", team, 100);
  if (department) checkLength("Department", department, 100);
  if (division) checkLength("Division", division, 100);
  if (designation) checkLength("Designation", designation, 100);
  if (grade) checkLength("Grade", grade, 100);

  const passwordHash = await hashPassword(input.password);

  const user = await prisma.user.create({
    data: {
      username,
      displayName: name,
      email,
      passwordHash,
      employeeId,
      team: team || null,
      department: department || null,
      division: division || null,
      jobTitle: designation || null,
      grade: grade || null,
      reportingManagerId,
      createdBy: actor.id,
    },
    select: USER_SELECT,
  });

  if (input.roleId) {
    await assignUserToRole(BigInt(input.roleId), user.id, actor);
  }

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "User",
    recordId: user.id,
    newValue: { email: user.email, employeeId: user.employeeId },
  });

  return user;
}

export interface UpdateUserInput {
  name?: string;
  email?: string;
  password?: string;
  employeeId?: string | null;
  team?: string | null;
  department?: string | null;
  division?: string | null;
  designation?: string | null;
  grade?: string | null;
  reportingManagerId?: string | null;
}

export async function updateUser(id: bigint, input: UpdateUserInput, actor: Actor) {
  const existing = await prisma.user.findFirst({ where: { id, isArchived: false } });
  if (!existing) throw Errors.notFound();

  const data: Record<string, unknown> = { updatedBy: actor.id };

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw Errors.requiredField("name");
    checkLength("Name", name, 120);
    data.displayName = name;
  }

  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) throw Errors.invalidValue("Email is not a valid address");
    checkLength("Email", email, 255);
    if (email !== existing.email && (await prisma.user.findFirst({ where: { email, NOT: { id } } }))) {
      throw Errors.duplicate("Email");
    }
    data.email = email;
  }

  if (input.password) {
    const policyError = validatePasswordPolicy(input.password);
    if (policyError) throw Errors.invalidValue(policyError);
    data.passwordHash = await hashPassword(input.password);
    data.mustChangePassword = true;
  }

  if (input.employeeId !== undefined) {
    const employeeId = input.employeeId?.trim() || null;
    if (employeeId) {
      checkLength("Employee ID", employeeId, 30);
      if (await prisma.user.findFirst({ where: { employeeId, NOT: { id } } })) {
        throw Errors.duplicate("Employee ID");
      }
    }
    data.employeeId = employeeId;
  }

  if (input.team !== undefined) {
    if (input.team) checkLength("Team", input.team, 100);
    data.team = input.team?.trim() || null;
  }
  if (input.department !== undefined) {
    if (input.department) checkLength("Department", input.department, 100);
    data.department = input.department?.trim() || null;
  }
  if (input.division !== undefined) {
    if (input.division) checkLength("Division", input.division, 100);
    data.division = input.division?.trim() || null;
  }
  if (input.designation !== undefined) {
    if (input.designation) checkLength("Designation", input.designation, 100);
    data.jobTitle = input.designation?.trim() || null;
  }
  if (input.grade !== undefined) {
    if (input.grade) checkLength("Grade", input.grade, 100);
    data.grade = input.grade?.trim() || null;
  }

  if (input.reportingManagerId !== undefined) {
    if (input.reportingManagerId === null) {
      data.reportingManagerId = null;
    } else {
      if (input.reportingManagerId === id.toString()) {
        throw Errors.invalidValue("An employee cannot be their own reporting manager");
      }
      const manager = await prisma.user.findFirst({
        where: { id: BigInt(input.reportingManagerId), isArchived: false },
      });
      if (!manager) throw Errors.invalidValue("Reporting manager not found");
      data.reportingManagerId = manager.id;
    }
  }

  const user = await prisma.user.update({ where: { id }, data, select: USER_SELECT });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "User",
    recordId: user.id,
    newValue: { email: user.email },
  });

  return user;
}

// Active/Inactive is a reversible operational toggle, distinct from
// isArchived (BR-042's permanent soft-delete) — auth.service.ts already
// blocks sign-in for any non-Active status, so this is a real, functioning
// account disable, not cosmetic. Reactivating also clears a lockout, since
// there is no separate "unlock" action anywhere in the app yet.
export async function setUserStatus(id: bigint, status: "Active" | "Inactive", actor: Actor) {
  if (id === actor.id && status === "Inactive") {
    throw Errors.invalidValue("You cannot deactivate your own account");
  }

  const existing = await prisma.user.findFirst({ where: { id, isArchived: false } });
  if (!existing) throw Errors.notFound();

  const user = await prisma.user.update({
    where: { id },
    data: {
      status,
      updatedBy: actor.id,
      ...(status === "Active" ? { failedLoginCount: 0, lockedUntil: null } : {}),
    },
    select: USER_SELECT,
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "StatusChange",
    recordType: "User",
    recordId: user.id,
    newValue: { status },
  });

  return user;
}
