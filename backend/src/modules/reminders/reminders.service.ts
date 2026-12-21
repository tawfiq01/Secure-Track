import { AcceptanceStatus, FixationStatus, InstanceStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

// FR-RMD (Step 6): "what needs a human's attention right now" — computed
// live, the same way overdue (BR-016) and expiring acceptances (FR-NFX) are,
// rather than pushed out by an actual notification channel (email/in-app),
// since no such channel exists yet (that's Step 9's "notifications" piece).
// This closes the gap Step 4 itself flagged: "no notification when a
// planned_fix_date passes unmet — overdue remediation surfacing is Step 6's
// reminders job, not this one's."
const STALE_STATUS_DAYS = 7;
const ACCEPTANCE_EXPIRY_WARNING_DAYS = 14;

const OPEN_INSTANCE_STATUSES: InstanceStatus[] = [InstanceStatus.Open];

function daysAgo(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d;
}

function daysFromNow(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

// An open instance nobody has posted a daily-status note on in
// STALE_STATUS_DAYS — surfaced so an owner is reminded to check in, not
// because anything is technically overdue yet.
async function listStaleInstances() {
  const instances = await prisma.affectedClientInstallation.findMany({
    where: { isArchived: false, instanceStatus: { in: OPEN_INSTANCE_STATUSES } },
    include: {
      vulnerability: { select: { id: true, vulnerabilityCode: true, title: true, internalSeverity: true } },
      installation: { include: { client: true } },
      dailyStatusUpdates: { orderBy: { createdAt: "desc" }, take: 1 },
      owner: { select: { id: true, username: true, displayName: true } },
    },
    orderBy: { dueDate: "asc" },
  });

  const cutoff = daysAgo(STALE_STATUS_DAYS);
  return instances
    .filter((i) => {
      const lastUpdate = i.dailyStatusUpdates[0]?.createdAt ?? i.createdAt;
      return lastUpdate < cutoff;
    })
    .map((i) => ({
      instanceId: i.id,
      vulnerability: i.vulnerability,
      client: i.installation.client.name,
      owner: i.owner,
      lastUpdateAt: i.dailyStatusUpdates[0]?.createdAt ?? i.createdAt,
    }));
}

// BR-016-adjacent, but about the remediation plan rather than the instance
// due date: a plannedFixDate that has already passed with no actualFixDate,
// for a vulnerability that hasn't itself been closed out another way.
async function listOverdueRemediations() {
  const today = new Date();
  const records = await prisma.remediationRecord.findMany({
    where: {
      isArchived: false,
      plannedFixDate: { lt: today },
      actualFixDate: null,
      vulnerability: {
        fixationStatus: { notIn: [FixationStatus.Released, FixationStatus.NonFixable, FixationStatus.FalsePositive] },
      },
    },
    include: {
      vulnerability: { select: { id: true, vulnerabilityCode: true, title: true, internalSeverity: true, fixationStatus: true } },
      assignedTo: { select: { id: true, username: true, displayName: true } },
    },
    orderBy: { plannedFixDate: "asc" },
  });
  return records;
}

// A still-Active risk acceptance whose expiry is coming up soon — a
// heads-up before it lapses and the instance falls back open/overdue
// (listOverdueInstances in vulnerabilities.service.ts already treats a
// *past* expiry as not protecting the instance; this is the warning
// before that point is reached).
async function listExpiringAcceptances() {
  const today = new Date();
  const warningCutoff = daysFromNow(ACCEPTANCE_EXPIRY_WARNING_DAYS);
  const acceptances = await prisma.riskAcceptance.findMany({
    where: {
      isArchived: false,
      expiresOn: { gte: today, lt: warningCutoff },
      instance: { acceptanceStatus: AcceptanceStatus.Active },
    },
    include: {
      instance: {
        include: {
          vulnerability: { select: { id: true, vulnerabilityCode: true, title: true, internalSeverity: true } },
          installation: { include: { client: true } },
        },
      },
      requestedBy: { select: { id: true, username: true, displayName: true } },
      approvedBy: { select: { id: true, username: true, displayName: true } },
    },
    orderBy: { expiresOn: "asc" },
  });
  return acceptances;
}

export async function listReminders() {
  const [staleInstances, overdueRemediations, expiringAcceptances] = await Promise.all([
    listStaleInstances(),
    listOverdueRemediations(),
    listExpiringAcceptances(),
  ]);

  return { staleInstances, overdueRemediations, expiringAcceptances };
}
