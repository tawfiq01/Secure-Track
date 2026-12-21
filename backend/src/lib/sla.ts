import { prisma } from "./prisma.js";
import { Severity, SlaSeverity, EnvironmentType } from "@prisma/client";

// Severity (vulnerability-level, includes Info) and SlaSeverity (SLA table,
// no Info — BR-015 defines no target for informational findings) are
// deliberately separate enums; this is the only place that needs to bridge them.
const SLA_SEVERITY: Partial<Record<Severity, SlaSeverity>> = {
  [Severity.Critical]: SlaSeverity.Critical,
  [Severity.High]: SlaSeverity.High,
  [Severity.Medium]: SlaSeverity.Medium,
  [Severity.Low]: SlaSeverity.Low,
};

// BR-015: target date = discovery date + SLA target days for the severity.
// A product-specific policy row wins over the product-agnostic default for
// the same severity and environment type.
export async function resolveTargetDays(
  severity: Severity,
  environmentType: EnvironmentType,
  productId: bigint | null,
  on: Date = new Date(),
): Promise<number | null> {
  const slaSeverity = SLA_SEVERITY[severity];
  if (!slaSeverity) return null;

  const baseWhere = {
    severity: slaSeverity,
    environmentType,
    isArchived: false,
    effectiveFrom: { lte: on },
    OR: [{ effectiveTo: null }, { effectiveTo: { gte: on } }],
  };

  if (productId) {
    const specific = await prisma.slaPolicy.findFirst({ where: { ...baseWhere, productId } });
    if (specific) return specific.targetDays;
  }
  const general = await prisma.slaPolicy.findFirst({ where: { ...baseWhere, productId: null } });
  return general?.targetDays ?? null;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}
