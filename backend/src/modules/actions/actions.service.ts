import {
  ActionPriority,
  ActionStatus,
  ActionTriggerRule,
  AcceptanceStatus,
  ComplianceFlag,
  ComponentType,
  DatabaseAccountType,
  DeploymentStatus,
  FixationStatus,
  IntegrationRiskLevel,
  NotificationType,
  SecurityAssessmentStatus,
  Severity,
  StatusHistoryEntityType,
  TestStatus,
  type Prisma,
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { nextCode } from "../../lib/codeSequence.js";
import { defaultDueDate } from "../../lib/actionPriority.js";
import { isObjectCreationPrivilege, resolveEffectivePrivileges } from "../../lib/databasePrivileges.js";
import type { Actor } from "../../lib/actor.js";
import * as notifications from "../notifications/notifications.service.js";
import * as vapt from "../vapt/vapt.service.js";
import * as vulnerabilitiesService from "../vulnerabilities/vulnerabilities.service.js";

const MODULE_CODE = "FR-ACT";

// Vulnerability states that no longer need AR-01/AR-02 attention — a fix
// that already shipped, was judged non-fixable, or turned out to be a
// false positive isn't "open" for action-rule purposes.
const VULNERABILITY_RESOLVED_STATES: FixationStatus[] = [
  FixationStatus.Released,
  FixationStatus.NonFixable,
  FixationStatus.FalsePositive,
];

function daysAgo(days: number): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

// ---------------------------------------------------------------------------
// FR-ACT-002: manual action creation from any record.
// ---------------------------------------------------------------------------
export interface CreateManualActionInput {
  actionTitle: string;
  relatedModule: string;
  relatedRecordType: string;
  relatedRecordId: string;
  clientId?: string;
  productId?: string;
  priority: ActionPriority;
  description?: string;
  responsiblePersonId: string;
  dueDate?: string;
}

export async function createManualAction(input: CreateManualActionInput, actor: Actor) {
  const responsiblePerson = await prisma.user.findUnique({ where: { id: BigInt(input.responsiblePersonId) } });
  if (!responsiblePerson || responsiblePerson.isArchived) throw Errors.notFound();

  return prisma.$transaction(async (tx) => {
    const action = await createActionRow(
      tx,
      {
        actionTitle: input.actionTitle.trim(),
        relatedModule: input.relatedModule.trim(),
        relatedRecordType: input.relatedRecordType.trim(),
        relatedRecordId: BigInt(input.relatedRecordId),
        clientId: input.clientId ? BigInt(input.clientId) : undefined,
        productId: input.productId ? BigInt(input.productId) : undefined,
        triggerRule: ActionTriggerRule.Manual,
        priority: input.priority,
        description: input.description,
        responsiblePersonId: BigInt(input.responsiblePersonId),
        assignedById: actor.id,
        dueDate: input.dueDate ? new Date(input.dueDate) : defaultDueDate(input.priority),
      },
      actor,
    );
    return action;
  });
}

async function createActionRow(
  tx: Prisma.TransactionClient,
  data: {
    actionTitle: string;
    relatedModule: string;
    relatedRecordType: string;
    relatedRecordId: bigint;
    clientId?: bigint;
    productId?: bigint;
    triggerRule: ActionTriggerRule;
    priority: ActionPriority;
    description?: string;
    responsiblePersonId: bigint;
    assignedById?: bigint;
    dueDate: Date;
  },
  actor: Actor | null,
) {
  const actionCode = await nextCode(tx, "ACT");
  const action = await tx.action.create({
    data: {
      actionCode,
      actionTitle: data.actionTitle,
      relatedModule: data.relatedModule,
      relatedRecordType: data.relatedRecordType,
      relatedRecordId: data.relatedRecordId,
      clientId: data.clientId,
      productId: data.productId,
      triggerRule: data.triggerRule,
      priority: data.priority,
      description: data.description,
      responsiblePersonId: data.responsiblePersonId,
      assignedById: data.assignedById,
      dueDate: data.dueDate,
      createdBy: actor?.id ?? data.responsiblePersonId,
    },
  });

  await notifications.notify(tx, {
    recipientUserId: data.responsiblePersonId,
    notificationType: NotificationType.Assignment,
    message: `${action.actionCode}: ${action.actionTitle}`,
    relatedRecordType: "Action",
    relatedRecordId: action.id,
    createdBy: actor?.id,
  });

  await writeAuditLog(
    {
      userId: actor?.id ?? null,
      userName: actor?.username ?? "system",
      moduleCode: MODULE_CODE,
      action: "Create",
      recordType: "Action",
      recordId: action.id,
      newValue: { actionCode, triggerRule: data.triggerRule, priority: data.priority },
    },
    tx,
  );

  return action;
}

// ---------------------------------------------------------------------------
// FR-ACT-001/BR-036: used both by recomputeAutomaticActions below and by
// other modules (integrations, database-permissions) wiring their own
// mutations straight to an action rule. De-duplicates on
// (triggerRule, relatedRecordType, relatedRecordId) while an action for
// that combination is still open — a resolved one doesn't block a new one
// if the condition recurs.
// ---------------------------------------------------------------------------
const OPEN_ACTION_STATUSES: ActionStatus[] = [ActionStatus.Open, ActionStatus.InProgress, ActionStatus.Blocked];

export interface AutomaticActionInput {
  triggerRule: ActionTriggerRule;
  actionTitle: string;
  relatedModule: string;
  relatedRecordType: string;
  relatedRecordId: bigint;
  clientId?: bigint;
  productId?: bigint;
  priority: ActionPriority;
  description?: string;
  responsiblePersonId: bigint;
}

export async function createAutomaticAction(
  input: AutomaticActionInput,
): Promise<{ action: Awaited<ReturnType<typeof createActionRow>>; created: boolean }> {
  const existing = await prisma.action.findFirst({
    where: {
      isArchived: false,
      triggerRule: input.triggerRule,
      relatedRecordType: input.relatedRecordType,
      relatedRecordId: input.relatedRecordId,
      status: { in: OPEN_ACTION_STATUSES },
    },
  });
  if (existing) return { action: existing, created: false };

  const action = await prisma.$transaction((tx) =>
    createActionRow(
      tx,
      {
        actionTitle: input.actionTitle,
        relatedModule: input.relatedModule,
        relatedRecordType: input.relatedRecordType,
        relatedRecordId: input.relatedRecordId,
        clientId: input.clientId,
        productId: input.productId,
        triggerRule: input.triggerRule,
        priority: input.priority,
        description: input.description,
        responsiblePersonId: input.responsiblePersonId,
        dueDate: defaultDueDate(input.priority),
      },
      null,
    ),
  );
  return { action, created: true };
}

// FR-ACT-007/BR-037: an automatic action is Auto-Resolved once its
// triggering condition clears. Manual actions are never touched here.
export async function autoResolveAutomatic(
  triggerRule: ActionTriggerRule,
  relatedRecordType: string,
  relatedRecordId: bigint,
) {
  const open = await prisma.action.findFirst({
    where: {
      isArchived: false,
      triggerRule,
      relatedRecordType,
      relatedRecordId,
      status: { in: OPEN_ACTION_STATUSES },
    },
  });
  if (!open) return null;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.action.update({
      where: { id: open.id },
      data: { status: ActionStatus.AutoResolved, progressPercentage: 100 },
    });
    await tx.statusHistory.create({
      data: {
        entityType: StatusHistoryEntityType.Action,
        entityId: open.id,
        fieldName: "status",
        oldValue: open.status,
        newValue: ActionStatus.AutoResolved,
        reason: "Triggering condition cleared",
        createdBy: open.responsiblePersonId,
      },
    });
    return updated;
  });
}

// ---------------------------------------------------------------------------
// FR-ACT-004: list views.
// ---------------------------------------------------------------------------
export interface ListActionsFilter {
  responsiblePersonId?: string;
  status?: ActionStatus;
  priority?: ActionPriority;
  overdueOnly?: boolean;
  clientId?: string;
  productId?: string;
}

export function listActions(filter: ListActionsFilter) {
  return prisma.action.findMany({
    where: {
      isArchived: false,
      responsiblePersonId: filter.responsiblePersonId ? BigInt(filter.responsiblePersonId) : undefined,
      status: filter.overdueOnly ? { in: OPEN_ACTION_STATUSES } : filter.status,
      priority: filter.priority,
      clientId: filter.clientId ? BigInt(filter.clientId) : undefined,
      productId: filter.productId ? BigInt(filter.productId) : undefined,
      dueDate: filter.overdueOnly ? { lt: new Date() } : undefined,
    },
    include: {
      responsiblePerson: { select: { id: true, username: true, displayName: true } },
      assignedBy: { select: { id: true, username: true, displayName: true } },
      client: { select: { id: true, name: true } },
      product: { select: { id: true, name: true } },
    },
    orderBy: [{ priority: "asc" }, { dueDate: "asc" }],
  });
}

export async function getAction(id: bigint) {
  const action = await prisma.action.findUnique({
    where: { id },
    include: {
      responsiblePerson: { select: { id: true, username: true, displayName: true } },
      assignedBy: { select: { id: true, username: true, displayName: true } },
      client: { select: { id: true, name: true } },
      product: { select: { id: true, name: true } },
    },
  });
  if (!action || action.isArchived) throw Errors.notFound();

  const timeline = await prisma.statusHistory.findMany({
    where: { entityType: StatusHistoryEntityType.Action, entityId: id },
    orderBy: { createdAt: "desc" },
  });
  return { ...action, timeline };
}

// ---------------------------------------------------------------------------
// FR-ACT-005: inline status/progress/evidence update. A P1 needs
// completionEvidence to reach Completed.
// ---------------------------------------------------------------------------
export interface UpdateActionInput {
  status?: ActionStatus;
  progressPercentage?: number;
  completionEvidence?: string;
  remarks?: string;
}

export async function updateAction(id: bigint, input: UpdateActionInput, actor: Actor) {
  const current = await prisma.action.findUnique({ where: { id } });
  if (!current || current.isArchived) throw Errors.notFound();

  const nextStatus = input.status ?? current.status;
  if (
    nextStatus === ActionStatus.Completed &&
    current.priority === ActionPriority.P1 &&
    !(input.completionEvidence?.trim() || current.completionEvidence?.trim())
  ) {
    throw Errors.actionCompletionRequiresEvidence();
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.action.update({
      where: { id },
      data: {
        status: input.status,
        progressPercentage:
          input.progressPercentage ?? (input.status === ActionStatus.Completed ? 100 : undefined),
        completionEvidence: input.completionEvidence?.trim() || undefined,
        remarks: input.remarks,
        updatedBy: actor.id,
      },
    });

    if (input.status && input.status !== current.status) {
      await tx.statusHistory.create({
        data: {
          entityType: StatusHistoryEntityType.Action,
          entityId: id,
          fieldName: "status",
          oldValue: current.status,
          newValue: input.status,
          createdBy: actor.id,
        },
      });
    }

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Update",
        recordType: "Action",
        recordId: id,
        previousValue: { status: current.status, progressPercentage: current.progressPercentage },
        newValue: { status: updated.status, progressPercentage: updated.progressPercentage },
      },
      tx,
    );

    return updated;
  });
}

// ---------------------------------------------------------------------------
// FR-ACT-001: the AR-01..AR-14 automatic action rules (AR-05 excluded — no
// Oracle patch-level field exists anywhere in this schema, see CLAUDE.md).
// Triggered by a manually-called recompute endpoint rather than a nightly
// job, the same honest deferral every prior step made for its own "no
// nightly job yet" gaps (BR-016's overdue flag, Step 5's acceptance expiry,
// Step 6's reminders, Step 7's coverage gaps). "Owner by role" (Technical
// Lead, DBA, Security Manager, Project Manager, Risk owner) falls back to
// whichever existing FK the record already carries, since no role/RBAC
// system exists yet (BR-040, deferred since Step 2) — see CLAUDE.md.
// ---------------------------------------------------------------------------
export async function recomputeAutomaticActions(actor: Actor) {
  const results = {
    created: 0,
    autoResolved: 0,
    rules: {} as Record<string, { created: number; autoResolved: number }>,
  };

  async function run(rule: ActionTriggerRule, fn: () => Promise<{ created: number; autoResolved: number }>) {
    const outcome = await fn();
    results.rules[rule] = outcome;
    results.created += outcome.created;
    results.autoResolved += outcome.autoResolved;
  }

  await run(ActionTriggerRule.Ar01, runAr01);
  await run(ActionTriggerRule.Ar02, runAr02);
  await run(ActionTriggerRule.Ar03, () => runUnsupportedTechnology(ActionTriggerRule.Ar03, "Java"));
  await run(ActionTriggerRule.Ar04, () => runUnsupportedTechnology(ActionTriggerRule.Ar04, "Oracle Forms"));
  await run(ActionTriggerRule.Ar06, runAr06);
  await run(ActionTriggerRule.Ar07, runAr07);
  await run(ActionTriggerRule.Ar08, runAr08);
  await run(ActionTriggerRule.Ar09, runAr09);
  await run(ActionTriggerRule.Ar10, runAr10);
  await run(ActionTriggerRule.Ar11, runAr11);
  await run(ActionTriggerRule.Ar12, runAr12);
  await run(ActionTriggerRule.Ar13, runAr13);
  await run(ActionTriggerRule.Ar14, runAr14);

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "ActionRecompute",
    newValue: results,
  });

  return results;
}

// AR-01: Critical vulnerability open, no owner or no target date.
async function runAr01() {
  let created = 0;
  const vulnerabilities = await prisma.vulnerability.findMany({
    where: {
      isArchived: false,
      internalSeverity: Severity.Critical,
      fixationStatus: { notIn: VULNERABILITY_RESOLVED_STATES },
      OR: [{ ownerUserId: null }, { targetDate: null }],
    },
    include: { product: true },
  });
  for (const v of vulnerabilities) {
    const responsiblePersonId = v.product.technicalLeadId ?? v.product.ownerUserId ?? v.reportedBy;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar01,
      actionTitle: `Critical vulnerability ${v.vulnerabilityCode} needs an owner and target date`,
      relatedModule: "FR-VUL",
      relatedRecordType: "Vulnerability",
      relatedRecordId: v.id,
      productId: v.productId,
      priority: ActionPriority.P1,
      description: v.title,
      responsiblePersonId,
    });
    if (result.created) created++;
  }
  // Auto-resolve: no longer Critical+unowned/no-date, or resolved outright.
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar01, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  let autoResolved = 0;
  const stillOpenIds = new Set(vulnerabilities.map((v) => v.id.toString()));
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar01, "Vulnerability", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-02: remediation overdue (plannedFixDate passed, not fixed/closed yet).
async function runAr02() {
  const today = new Date();
  const overdue = await prisma.remediationRecord.findMany({
    where: {
      isArchived: false,
      plannedFixDate: { lt: today },
      actualFixDate: null,
      vulnerability: { fixationStatus: { notIn: VULNERABILITY_RESOLVED_STATES } },
    },
    include: { vulnerability: true },
  });
  let created = 0;
  for (const r of overdue) {
    const priority = r.vulnerability.internalSeverity === Severity.Critical ? ActionPriority.P1 : ActionPriority.P2;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar02,
      actionTitle: `Remediation for ${r.vulnerability.vulnerabilityCode} is overdue`,
      relatedModule: "FR-REM",
      relatedRecordType: "Vulnerability",
      relatedRecordId: r.vulnerabilityId,
      productId: r.vulnerability.productId,
      priority,
      responsiblePersonId: r.assignedToUserId,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar02, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(overdue.map((r) => r.vulnerabilityId.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar02, "Vulnerability", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-03/AR-04: unsupported Java / unsupported Oracle Forms on an
// installation (BR-010's complianceFlag, Step 2/3).
async function runUnsupportedTechnology(rule: ActionTriggerRule, technologyName: string) {
  const rows = await prisma.installationTechnology.findMany({
    where: {
      isArchived: false,
      complianceFlag: ComplianceFlag.Unsupported,
      technologyVersion: { technology: { name: technologyName } },
    },
    include: {
      installation: { include: { application: true, environment: true } },
    },
  });
  let created = 0;
  for (const row of rows) {
    const priority = row.installation.environment.isProduction ? ActionPriority.P1 : ActionPriority.P2;
    const owner = row.installation.application.technicalLeadId ?? (await resolveProductOwner(row.installation.productId));
    if (!owner) continue;
    const result = await createAutomaticAction({
      triggerRule: rule,
      actionTitle: `Unsupported ${technologyName} on installation #${row.installationId}`,
      relatedModule: "FR-TEC",
      relatedRecordType: "InstallationTechnology",
      relatedRecordId: row.id,
      productId: row.installation.productId,
      clientId: row.installation.clientId,
      priority,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: rule, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(rows.map((r) => r.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(rule, "InstallationTechnology", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

async function resolveProductOwner(productId: bigint): Promise<bigint | undefined> {
  const product = await prisma.product.findUnique({ where: { id: productId } });
  return product?.technicalLeadId ?? product?.ownerUserId ?? undefined;
}

// AR-06: a dependency (AffectedComponent) linked to an open High/Critical vulnerability.
async function runAr06() {
  const components = await prisma.affectedComponent.findMany({
    where: {
      isArchived: false,
      componentType: ComponentType.Dependency,
      vulnerability: {
        fixationStatus: { notIn: VULNERABILITY_RESOLVED_STATES },
        internalSeverity: { in: [Severity.Critical, Severity.High] },
      },
    },
    include: { vulnerability: { include: { product: true } } },
  });
  let created = 0;
  for (const c of components) {
    const owner = c.vulnerability.product.technicalLeadId ?? c.vulnerability.product.ownerUserId ?? c.vulnerability.reportedBy;
    const priority = c.vulnerability.internalSeverity === Severity.Critical ? ActionPriority.P1 : ActionPriority.P2;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar06,
      actionTitle: `Vulnerable dependency on ${c.vulnerability.vulnerabilityCode}`,
      relatedModule: "FR-DEP",
      relatedRecordType: "AffectedComponent",
      relatedRecordId: c.id,
      productId: c.vulnerability.productId,
      priority,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar06, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(components.map((c) => c.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar06, "AffectedComponent", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-07: application never security tested (reuses Step 7's listNeverTested).
async function runAr07() {
  const applications = await vapt.listNeverTested();
  let created = 0;
  for (const app of applications) {
    const owner = app.technicalLeadId ?? (await resolveProductOwner(app.productId));
    if (!owner) continue;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar07,
      actionTitle: `${app.name} has never been security tested`,
      relatedModule: "FR-VAPT",
      relatedRecordType: "Application",
      relatedRecordId: app.id,
      productId: app.productId,
      priority: ActionPriority.P2,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar07, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(applications.map((a) => a.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar07, "Application", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-08: a third-party integration's security assessment is overdue.
async function runAr08() {
  const integrations = await prisma.thirdPartyIntegration.findMany({
    where: { isArchived: false, securityAssessmentStatus: SecurityAssessmentStatus.Overdue },
  });
  let created = 0;
  for (const i of integrations) {
    const owner = i.technicalOwnerId ?? i.businessOwnerId;
    if (!owner) continue;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar08,
      actionTitle: `Security assessment overdue for integration ${i.integrationCode}`,
      relatedModule: "FR-INT",
      relatedRecordType: "ThirdPartyIntegration",
      relatedRecordId: i.id,
      productId: i.productId,
      priority: ActionPriority.P2,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar08, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(integrations.map((i) => i.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar08, "ThirdPartyIntegration", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-09: a Released fix pending client deployment for over 14 days
// (NotPlanned/PendingScheduling). "14 days in that state" is approximated
// from the instance row's own updatedAt, since deployment-status changes
// don't yet write to StatusHistory (a Step 4 gap, not this step's to fix).
async function runAr09() {
  const cutoff = daysAgo(14);
  const instances = await prisma.affectedClientInstallation.findMany({
    where: {
      isArchived: false,
      deploymentStatus: { in: [DeploymentStatus.NotPlanned, DeploymentStatus.PendingScheduling] },
      updatedAt: { lt: cutoff },
      vulnerability: { fixationStatus: FixationStatus.Released },
    },
    include: { installation: { include: { client: true } }, vulnerability: true },
  });
  let created = 0;
  for (const i of instances) {
    const owner = i.installation.client.relationshipOwnerId ?? i.ownerUserId;
    if (!owner) continue;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar09,
      actionTitle: `Deployment pending for ${i.vulnerability.vulnerabilityCode} at ${i.installation.client.name}`,
      relatedModule: "FR-DPL",
      relatedRecordType: "AffectedClientInstallation",
      relatedRecordId: i.id,
      clientId: i.clientId,
      priority: ActionPriority.P2,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar09, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(instances.map((i) => i.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar09, "AffectedClientInstallation", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-10: a prohibited privilege (object-creation), direct or inherited
// through a role, on an ApplicationRuntime account — dedups on the account
// (same key as databasePermissions.service.ts's evaluateCompliance, which
// wires this immediately on every privilege/grant change; this sweep is
// the safety net for accounts that changed before that wiring existed, or
// whose role chain changed via a path evaluateCompliance didn't re-walk).
async function runAr10() {
  const runtimeAccounts = await prisma.databaseAccount.findMany({
    where: { isArchived: false, accountType: DatabaseAccountType.ApplicationRuntime },
    include: { instance: true },
  });
  let created = 0;
  const violatingAccountIds: string[] = [];
  for (const account of runtimeAccounts) {
    const effective = await resolveEffectivePrivileges(account.id);
    if (!effective.some((p) => isObjectCreationPrivilege(p.privilegeType))) continue;
    violatingAccountIds.push(account.id.toString());

    const owner = account.ownerUserId ?? (await resolveProductOwner(account.instance.productId));
    if (!owner) continue;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar10,
      actionTitle: `Prohibited CREATE privilege on runtime account ${account.databaseUsername}`,
      relatedModule: "FR-DB",
      relatedRecordType: "DatabaseAccount",
      relatedRecordId: account.id,
      productId: account.instance.productId,
      clientId: account.instance.clientId,
      priority: ActionPriority.P1,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar10, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(violatingAccountIds);
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar10, "DatabaseAccount", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-11: certificate expiring within 30 days (≤7 days raises to P1).
async function runAr11() {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() + 30);
  const integrations = await prisma.thirdPartyIntegration.findMany({
    where: { isArchived: false, certificateExpiryDate: { not: null, lt: cutoff } },
  });
  let created = 0;
  const today = new Date();
  for (const i of integrations) {
    const owner = i.technicalOwnerId ?? i.businessOwnerId;
    if (!owner || !i.certificateExpiryDate) continue;
    const daysLeft = Math.ceil((i.certificateExpiryDate.getTime() - today.getTime()) / 86_400_000);
    const priority = daysLeft <= 7 ? ActionPriority.P1 : ActionPriority.P3;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar11,
      actionTitle: `Certificate for integration ${i.integrationCode} expires in ${daysLeft} day(s)`,
      relatedModule: "FR-INT",
      relatedRecordType: "ThirdPartyIntegration",
      relatedRecordId: i.id,
      productId: i.productId,
      priority,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar11, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(integrations.map((i) => i.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar11, "ThirdPartyIntegration", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-12: an expired risk acceptance — the exact "expired" condition
// vulnerabilities.service.ts's listOverdueInstances already uses for BR-016.
async function runAr12() {
  const overdue = await vulnerabilitiesService.listOverdueInstances();
  const expired = overdue.filter(
    (i) => i.acceptanceStatus === AcceptanceStatus.Active && i.riskAcceptance && i.riskAcceptance.expiresOn && i.riskAcceptance.expiresOn < new Date(),
  );
  let created = 0;
  for (const i of expired) {
    const owner = i.ownerUserId ?? i.riskAcceptance!.requestedByUserId;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar12,
      actionTitle: `Risk acceptance expired for ${i.vulnerability.vulnerabilityCode}`,
      relatedModule: "FR-NFX",
      relatedRecordType: "AffectedClientInstallation",
      relatedRecordId: i.id,
      clientId: i.clientId,
      priority: ActionPriority.P1,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar12, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(expired.map((i) => i.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar12, "AffectedClientInstallation", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-13: security retesting pending for more than 14 days.
async function runAr13() {
  const cutoff = daysAgo(14);
  const tests = await prisma.securityTest.findMany({
    where: { isArchived: false, status: TestStatus.RetestingRequired, updatedAt: { lt: cutoff } },
    include: { application: true },
  });
  let created = 0;
  for (const t of tests) {
    const owner = t.application.technicalLeadId ?? (await resolveProductOwner(t.application.productId));
    if (!owner) continue;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar13,
      actionTitle: `Retest pending for ${t.testCode}`,
      relatedModule: "FR-VAPT",
      relatedRecordType: "SecurityTest",
      relatedRecordId: t.id,
      productId: t.application.productId,
      priority: ActionPriority.P3,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar13, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(tests.map((t) => t.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar13, "SecurityTest", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}

// AR-14: a High or Critical risk third-party integration.
async function runAr14() {
  const integrations = await prisma.thirdPartyIntegration.findMany({
    where: { isArchived: false, riskLevel: { in: [IntegrationRiskLevel.High, IntegrationRiskLevel.Critical] } },
  });
  let created = 0;
  for (const i of integrations) {
    const owner = i.technicalOwnerId ?? i.businessOwnerId;
    if (!owner) continue;
    const result = await createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar14,
      actionTitle: `${i.riskLevel} risk third-party integration ${i.integrationCode}`,
      relatedModule: "FR-INT",
      relatedRecordType: "ThirdPartyIntegration",
      relatedRecordId: i.id,
      productId: i.productId,
      priority: ActionPriority.P2,
      responsiblePersonId: owner,
    });
    if (result.created) created++;
  }
  const openActions = await prisma.action.findMany({
    where: { triggerRule: ActionTriggerRule.Ar14, status: { in: OPEN_ACTION_STATUSES }, isArchived: false },
  });
  const stillOpenIds = new Set(integrations.map((i) => i.id.toString()));
  let autoResolved = 0;
  for (const a of openActions) {
    if (!stillOpenIds.has(a.relatedRecordId.toString())) {
      await autoResolveAutomatic(ActionTriggerRule.Ar14, "ThirdPartyIntegration", a.relatedRecordId);
      autoResolved++;
    }
  }
  return { created, autoResolved };
}
