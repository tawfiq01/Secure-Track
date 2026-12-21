import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { verifyPassword } from "./password.js";
import { env } from "../../config/env.js";

export interface AuthenticatedUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  mfaEnabled: boolean;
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
  };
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
  };
}
