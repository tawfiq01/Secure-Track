import {
  ActionPriority,
  ActionStatus,
  ClientFindingStatus,
  DatabaseAccountType,
  DatabaseComplianceStatus,
  DependencyComparisonStatus,
  FixationStatus,
  Severity,
  TestStatus,
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import * as vapt from "../vapt/vapt.service.js";
import * as vulnerabilitiesService from "../vulnerabilities/vulnerabilities.service.js";

// FR-DSH (M01): a small, honestly-chosen subset of Section 28's 24 cards and
// 11 KPIs — not the full dashboard (heatmap, trend charts, daily snapshots,
// drill-down, global filters, and the Section 28.4 risk-rating engine are
// all deferred, see CLAUDE.md). Everything here is computed live on
// request ("as of" = now), the same honest deferral every prior step made
// for its own "no nightly job yet" gaps.
const VULNERABILITY_RESOLVED_STATES: FixationStatus[] = [
  FixationStatus.Released,
  FixationStatus.NonFixable,
  FixationStatus.FalsePositive,
];
const CLIENT_FINDING_CLOSED_STATES: ClientFindingStatus[] = [ClientFindingStatus.Closed, ClientFindingStatus.Rejected];
const OPEN_ACTION_STATUSES: ActionStatus[] = [ActionStatus.Open, ActionStatus.InProgress, ActionStatus.Blocked];

export async function getDashboard() {
  const [
    totalVulnerabilities,
    openVulnerabilities,
    openCritical,
    openHigh,
    overdueInstances,
    openClientFindings,
    neverTestedApplications,
    outdatedDependencies,
    dbViolations,
    totalRuntimeAccounts,
    overdueHighPriorityActions,
    expiringCertificates,
    immediateActions,
    testedApplicationCount,
    applicationCount,
    releasedCount,
  ] = await Promise.all([
    prisma.vulnerability.count({ where: { isArchived: false } }),
    prisma.vulnerability.count({ where: { isArchived: false, fixationStatus: { notIn: VULNERABILITY_RESOLVED_STATES } } }),
    prisma.vulnerability.count({
      where: { isArchived: false, internalSeverity: Severity.Critical, fixationStatus: { notIn: VULNERABILITY_RESOLVED_STATES } },
    }),
    prisma.vulnerability.count({
      where: { isArchived: false, internalSeverity: Severity.High, fixationStatus: { notIn: VULNERABILITY_RESOLVED_STATES } },
    }),
    vulnerabilitiesService.listOverdueInstances(),
    prisma.clientFinding.count({ where: { isArchived: false, status: { notIn: CLIENT_FINDING_CLOSED_STATES } } }),
    vapt.listNeverTested(),
    prisma.clientDependencyVersion.count({ where: { isArchived: false, comparisonStatus: DependencyComparisonStatus.Outdated } }),
    prisma.databaseAccount.count({ where: { isArchived: false, complianceStatus: DatabaseComplianceStatus.Violation } }),
    prisma.databaseAccount.count({ where: { isArchived: false, accountType: DatabaseAccountType.ApplicationRuntime } }),
    prisma.action.count({
      where: {
        isArchived: false,
        status: { in: OPEN_ACTION_STATUSES },
        priority: { in: [ActionPriority.P1, ActionPriority.P2] },
        dueDate: { lt: new Date() },
      },
    }),
    prisma.thirdPartyIntegration.findMany({
      where: { isArchived: false, certificateExpiryDate: { not: null } },
      select: { certificateExpiryDate: true },
    }),
    prisma.action.findMany({
      where: { isArchived: false, status: { in: OPEN_ACTION_STATUSES }, priority: ActionPriority.P1 },
      include: { responsiblePerson: { select: { id: true, username: true, displayName: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.securityTest.findMany({
      where: { isArchived: false, status: { in: [TestStatus.Completed, TestStatus.PartiallyTested, TestStatus.RetestingCompleted] } },
      select: { applicationId: true },
      distinct: ["applicationId"],
    }),
    prisma.application.count({ where: { isArchived: false } }),
    prisma.remediationRecord.count({ where: { isArchived: false, actualFixDate: { not: null } } }),
  ]);

  const cutoff30 = new Date();
  cutoff30.setUTCDate(cutoff30.getUTCDate() + 30);
  const certificatesExpiringSoon = expiringCertificates.filter((i) => i.certificateExpiryDate! < cutoff30).length;

  const oldestImmediateAction = immediateActions[0] ?? null;
  const oldestAgeDays = oldestImmediateAction
    ? Math.floor((Date.now() - oldestImmediateAction.createdAt.getTime()) / 86_400_000)
    : null;

  return {
    asOf: new Date(),
    cards: {
      c01TotalVulnerabilities: totalVulnerabilities,
      c02OpenVulnerabilities: openVulnerabilities,
      c03OpenCriticalHigh: { critical: openCritical, high: openHigh },
      c04OverdueInstances: overdueInstances.length,
      c06OpenClientFindings: openClientFindings,
      c09NeverTestedApplications: neverTestedApplications.length,
      c18OutdatedClientDependencies: outdatedDependencies,
      c20DatabasePermissionViolations: dbViolations,
      c21OverdueHighPriorityActions: overdueHighPriorityActions,
      c22CertificatesExpiring30d: certificatesExpiringSoon,
    },
    kpis: {
      kpi01SecurityTestingCoveragePct: applicationCount > 0 ? round1((testedApplicationCount.length / applicationCount) * 100) : null,
      kpi02VulnerabilityRemediationPct:
        totalVulnerabilities > 0 ? round1((releasedCount / totalVulnerabilities) * 100) : null,
      kpi09DatabasePermissionCompliancePct:
        totalRuntimeAccounts > 0 ? round1(((totalRuntimeAccounts - dbViolations) / totalRuntimeAccounts) * 100) : null,
    },
    immediateActionsPanel: {
      count: immediateActions.length,
      oldestAgeDays,
      items: immediateActions.slice(0, 10),
    },
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
