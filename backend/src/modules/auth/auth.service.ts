import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { hashPassword, validatePasswordPolicy, verifyPassword } from "./password.js";
import { env } from "../../config/env.js";
import { isSuperAdmin } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";

export interface AuthenticatedUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  mfaEnabled: boolean;
  isSuperAdmin: boolean;
}

interface LoginContext {
  ipAddress?: string;
  userAgent?: string;
  correlationId?: string;
}

/**
 * ST-1001: the same message is returned whether the username is unknown or the
 * password is wrong (EH-04 / SC-03), so no response ever discloses which
 * accounts exist. NFR-AUT-002: 5 failures in 15 minutes locks the account.
 */
export async function login(
  username: string,
  password: string,
  ctx: LoginContext,
): Promise<AuthenticatedUser> {
  const user = await prisma.user.findUnique({
    where: { username: username.trim().toLowerCase() },
  });

  if (!user || user.isArchived) {
    throw Errors.invalidCredentials();
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw Errors.accountLocked();
  }

  if (user.status !== "Active") {
    throw Errors.accountNotActive();
  }

  const passwordOk = await verifyPassword(user.passwordHash, password);

  if (!passwordOk) {
    const failedCount = user.failedLoginCount + 1;
    const lockoutTriggered = failedCount >= env.LOGIN_MAX_FAILED_ATTEMPTS;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: failedCount,
        lockedUntil: lockoutTriggered
          ? new Date(Date.now() + env.LOGIN_LOCKOUT_MINUTES * 60_000)
          : user.lockedUntil,
      },
    });

    await writeAuditLog({
      userId: user.id,
      userName: user.username,
      moduleCode: "FR-USR",
      action: "LoginFailed",
      recordType: "User",
      recordId: user.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
    });

    throw Errors.invalidCredentials();
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });

  await writeAuditLog({
    userId: user.id,
    userName: user.username,
    moduleCode: "FR-USR",
    action: "Login",
    recordType: "User",
    recordId: user.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
  });

  return {
    id: user.id.toString(),
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    mfaEnabled: user.mfaEnabled,
    isSuperAdmin: await isSuperAdmin(user.id),
  };
}

// Self-service password change: distinct from updateUser's admin-driven
// password reset (users.service.ts), which sets mustChangePassword true for
// the next login. This is the user acting on their own account — the
// current password is re-verified first (not just the live session), and
// on success mustChangePassword is cleared rather than set.
export async function changeOwnPassword(actor: Actor, currentPassword: string, newPassword: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: actor.id } });
  if (!user || user.isArchived) throw Errors.notFound();

  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw Errors.invalidValue("Current password is incorrect");
  }
  if (currentPassword === newPassword) {
    throw Errors.invalidValue("New password must be different from the current password");
  }
  const policyError = validatePasswordPolicy(newPassword);
  if (policyError) throw Errors.invalidValue(policyError);

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, updatedBy: actor.id },
  });

  // BR-033: never log the password itself, only that a change happened.
  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: "FR-USR",
    action: "Update",
    recordType: "User",
    recordId: actor.id,
    newValue: { passwordChanged: true },
  });
}

export async function getSessionUser(userId: bigint): Promise<AuthenticatedUser | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.isArchived || user.status !== "Active") return null;
  return {
    id: user.id.toString(),
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    mfaEnabled: user.mfaEnabled,
    isSuperAdmin: await isSuperAdmin(user.id),
  };
}
