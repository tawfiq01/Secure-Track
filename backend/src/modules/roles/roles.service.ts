import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "RBAC";

// FR-IMP's Role column (employee-import.service.ts's matchRole) is matched
// case-insensitively against exactly these code/name values, so a role
// created here is immediately usable in the next Migration upload — no
// separate "Migration" flag or copy of the role list to keep in sync.
export async function listRoles() {
  const roles = await prisma.role.findMany({
    where: { isArchived: false },
    orderBy: { name: "asc" },
    include: { userRoles: { where: { isArchived: false }, select: { id: true } } },
  });
  return roles.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    isSystem: r.isSystem,
    userCount: r.userRoles.length,
  }));
}

export async function createRole(input: { code: string; name: string; description?: string }, actor: Actor) {
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();

  const existing = await prisma.role.findFirst({ where: { OR: [{ code }, { name }] } });
  if (existing) throw Errors.duplicate("Role code or name");

  const role = await prisma.role.create({
    data: { code, name, description: input.description?.trim() || null, createdBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "Role",
    recordId: role.id,
    newValue: { code: role.code, name: role.name },
  });

  return role;
}

export async function getRole(id: bigint) {
  const role = await prisma.role.findFirst({
    where: { id, isArchived: false },
    include: {
      userRoles: {
        where: { isArchived: false },
        include: { user: { select: { id: true, displayName: true, username: true, employeeId: true } } },
      },
    },
  });
  if (!role) throw Errors.notFound();
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    users: role.userRoles.map((ur) => ur.user),
  };
}

// Mapping a role to a user outside bulk import (FR-IMP already does this one
// row at a time during commit) — idempotent, same pattern as
// employeeImport.service.ts's role grant: a repeat assignment is a no-op,
// not an error.
export async function assignUserToRole(roleId: bigint, userId: bigint, actor: Actor) {
  const role = await prisma.role.findFirst({ where: { id: roleId, isArchived: false } });
  if (!role) throw Errors.notFound();
  const user = await prisma.user.findFirst({ where: { id: userId, isArchived: false } });
  if (!user) throw Errors.notFound();

  const existing = await prisma.userRole.findFirst({ where: { roleId, userId, isArchived: false } });
  if (!existing) {
    await prisma.userRole.create({ data: { roleId, userId, createdBy: actor.id } });
    await writeAuditLog({
      userId: actor.id,
      userName: actor.username,
      moduleCode: MODULE_CODE,
      action: "PermissionChange",
      recordType: "UserRole",
      recordId: roleId,
      newValue: { roleId: roleId.toString(), userId: userId.toString(), assigned: true },
    });
  }

  return getRole(roleId);
}

// Soft-archive the mapping row (BR-042) rather than deleting it — same
// convention as every other join table in this codebase.
export async function unassignUserFromRole(roleId: bigint, userId: bigint, actor: Actor) {
  const userRole = await prisma.userRole.findFirst({ where: { roleId, userId, isArchived: false } });
  if (userRole) {
    await prisma.userRole.update({
      where: { id: userRole.id },
      data: { isArchived: true, updatedBy: actor.id },
    });
    await writeAuditLog({
      userId: actor.id,
      userName: actor.username,
      moduleCode: MODULE_CODE,
      action: "PermissionChange",
      recordType: "UserRole",
      recordId: roleId,
      newValue: { roleId: roleId.toString(), userId: userId.toString(), assigned: false },
    });
  }

  return getRole(roleId);
}
