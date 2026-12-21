import { createHash } from "node:crypto";
import type { Prisma, AuditAction } from "@prisma/client";
import { prisma } from "./prisma.js";

// NFR-LOG-001: every significant change writes an audit entry in the same
// transaction as the change (ADR-06). NFR-LOG-002: the store is hash-chained
// so alteration is detectable; a nightly job (not yet built) re-verifies the
// chain end to end. This single-row chain is adequate for Phase 1 volume;
// if audit write throughput ever becomes a bottleneck, revisit before
// sharding the chain, since a split chain is a bigger change than this.
const GENESIS_HASH = "0".repeat(64);

export interface AuditEntryInput {
  userId: bigint | null;
  userName: string;
  moduleCode: string;
  action: AuditAction;
  recordType?: string;
  recordId?: bigint;
  previousValue?: unknown;
  newValue?: unknown;
  ipAddress?: string;
  userAgent?: string;
  correlationId?: string;
}

function hashEntry(previousHash: string, entry: AuditEntryInput, occurredAt: Date): string {
  const payload = JSON.stringify({
    previousHash,
    occurredAt: occurredAt.toISOString(),
    userId: entry.userId?.toString() ?? null,
    moduleCode: entry.moduleCode,
    action: entry.action,
    recordType: entry.recordType ?? null,
    recordId: entry.recordId?.toString() ?? null,
    previousValue: entry.previousValue ?? null,
    newValue: entry.newValue ?? null,
  });
  return createHash("sha256").update(payload).digest("hex");
}

/**
 * Writes one audit entry. Pass `tx` when the audit entry must commit atomically
 * with the business change it records (ADR-06); omit it only for standalone
 * events such as sign-in/sign-out that have no other row to commit with.
 */
export async function writeAuditLog(
  entry: AuditEntryInput,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  const last = await tx.auditLog.findFirst({
    orderBy: { id: "desc" },
    select: { entryHash: true },
  });
  const previousHash = last?.entryHash ?? GENESIS_HASH;
  const occurredAt = new Date();
  const entryHash = hashEntry(previousHash, entry, occurredAt);

  await tx.auditLog.create({
    data: {
      occurredAt,
      userId: entry.userId ?? undefined,
      userName: entry.userName,
      moduleCode: entry.moduleCode,
      action: entry.action,
      recordType: entry.recordType,
      recordId: entry.recordId,
      previousValue: entry.previousValue as Prisma.InputJsonValue | undefined,
      newValue: entry.newValue as Prisma.InputJsonValue | undefined,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      correlationId: entry.correlationId,
      previousHash,
      entryHash,
    },
  });
}
