import { AcceptanceStatus, InstanceStatus, Severity } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

// FR-MGB (Step 6, CR-01/Appendix A): a per-product rollup for management —
// open counts by severity, how many are overdue, how many are only open
// because of a risk acceptance, and how many have gone stale (no daily
// status update lately). This is a narrower, fixed scorecard, not the
// general-purpose dashboard/report/export builder that's Step 9's job.
//
// Computed by pulling every non-archived instance once and aggregating in
// JS, the same approach recomputeClosureStatus (Step 3) and the overdue
// query use — adequate at Phase 1 volume; revisit with a grouped SQL query
// before this becomes a bottleneck.
const RESOLVED_STATUSES: InstanceStatus[] = [InstanceStatus.Closed, InstanceStatus.NotAffected, InstanceStatus.FalsePositive];
const STALE_STATUS_DAYS = 7;

export async function getManagementBoard() {
  const today = new Date();
  const staleCutoff = new Date();
  staleCutoff.setDate(staleCutoff.getDate() - STALE_STATUS_DAYS);

  const products = await prisma.product.findMany({ where: { isArchived: false }, select: { id: true, name: true, code: true } });

  const instances = await prisma.affectedClientInstallation.findMany({
    where: { isArchived: false },
    select: {
      instanceStatus: true,
      acceptanceStatus: true,
      dueDate: true,
      createdAt: true,
      vulnerability: { select: { productId: true, internalSeverity: true } },
      dailyStatusUpdates: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });

  const bySeverityKey = (s: Severity) => `open${s}` as const;

  return products.map((product) => {
    const rows = instances.filter((i) => i.vulnerability.productId === product.id);
    const open = rows.filter((i) => !RESOLVED_STATUSES.includes(i.instanceStatus));

    const counts: Record<string, number> = { openCritical: 0, openHigh: 0, openMedium: 0, openLow: 0, openInfo: 0 };
    for (const i of open) counts[bySeverityKey(i.vulnerability.internalSeverity)]++;

    const overdueCount = open.filter((i) => {
      if (!i.dueDate || i.dueDate >= today) return false;
      return i.acceptanceStatus !== AcceptanceStatus.Active;
    }).length;

    const acceptedCount = rows.filter((i) => i.instanceStatus === InstanceStatus.Accepted).length;

    const staleCount = open.filter((i) => {
      const lastUpdate = i.dailyStatusUpdates[0]?.createdAt ?? i.createdAt;
      return lastUpdate < staleCutoff;
    }).length;

    return {
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      openCount: open.length,
      openCritical: counts.openCritical,
      openHigh: counts.openHigh,
      openMedium: counts.openMedium,
      openLow: counts.openLow,
      overdueCount,
      acceptedCount,
      staleCount,
    };
  });
}
