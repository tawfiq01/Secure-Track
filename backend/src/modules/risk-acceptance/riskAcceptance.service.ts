import { AcceptanceStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { assertAcceptanceTransition } from "../../lib/acceptance.js";
import { assertInstallationAccess } from "../../lib/productAccess.js";
import { assertInstanceWorkflowOpen, reevaluateInstanceStatus } from "../vulnerabilities/vulnerabilities.service.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "FR-NFX";

const userSummarySelect = { id: true, username: true, displayName: true, email: true } as const;

async function loadInstance(instanceId: bigint) {
  const instance = await prisma.affectedClientInstallation.findUnique({ where: { id: instanceId } });
  if (!instance || instance.isArchived) throw Errors.notFound();
  return instance;
}

// FR-NFX (simplified per business decision): accepting risk for an instance
// is a single save, not a request that waits for a separate person's
// approval — there never was a real second-approver role behind that step
// (BR-040's RBAC is still deferred), so this writes the acceptance straight
// to Active in one transaction. Reuses the same RiskAcceptance row across
// repeated accepts (re-accept after Expired/Revoked) rather than creating a
// new one each time — the timeline of past decisions already lives in
// status_history. expiresOn is required — an acceptance with no end date
// would never expire, defeating the whole point of this step's scope.
export interface AcceptRiskInput {
  justification: string;
  expiresOn: string;
}

export async function acceptRisk(instanceId: bigint, input: AcceptRiskInput, actor: Actor) {
  if (!input.justification.trim()) throw Errors.invalidValue("Give a justification for accepting this risk");
  if (!input.expiresOn) throw Errors.invalidValue("Give an expiry date for this risk acceptance");

  const instance = await loadInstance(instanceId);
  await assertInstallationAccess(instance.installationId, actor);
  assertInstanceWorkflowOpen(instance);
  assertAcceptanceTransition(instance.acceptanceStatus, AcceptanceStatus.Active);

  const expiresOn = new Date(input.expiresOn);
  if (expiresOn.getTime() <= Date.now()) {
    throw Errors.invalidValue("The expiry date must be in the future");
  }

  const existing = await prisma.riskAcceptance.findUnique({ where: { instanceId } });
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const record = existing
      ? await tx.riskAcceptance.update({
          where: { instanceId },
          data: {
            justification: input.justification.trim(),
            requestedByUserId: actor.id,
            requestedOn: now,
            approvedByUserId: actor.id,
            approvedOn: now,
            expiresOn,
            revokedByUserId: null,
            revokedOn: null,
            revokeReason: null,
            updatedBy: actor.id,
          },
        })
      : await tx.riskAcceptance.create({
          data: {
            instanceId,
            justification: input.justification.trim(),
            requestedByUserId: actor.id,
            requestedOn: now,
            approvedByUserId: actor.id,
            approvedOn: now,
            expiresOn,
            createdBy: actor.id,
          },
        });

    await tx.affectedClientInstallation.update({
      where: { id: instanceId },
      data: { acceptanceStatus: AcceptanceStatus.Active, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Acceptance",
        entityId: instanceId,
        fieldName: "acceptanceStatus",
        oldValue: instance.acceptanceStatus,
        newValue: AcceptanceStatus.Active,
        reason: input.justification,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: existing ? "Update" : "Create",
        recordType: "RiskAcceptance",
        recordId: record.id,
        previousValue: { acceptanceStatus: instance.acceptanceStatus },
        newValue: { acceptanceStatus: AcceptanceStatus.Active, justification: input.justification },
      },
      tx,
    );

    await reevaluateInstanceStatus(instanceId, tx, actor);
    return record;
  });
}

export interface RevokeAcceptanceInput {
  reason: string;
}

export async function revokeAcceptance(instanceId: bigint, input: RevokeAcceptanceInput, actor: Actor) {
  if (!input.reason.trim()) throw Errors.invalidValue("Give a reason for revoking this risk acceptance");

  const instance = await loadInstance(instanceId);
  await assertInstallationAccess(instance.installationId, actor);
  assertAcceptanceTransition(instance.acceptanceStatus, AcceptanceStatus.Revoked);

  const riskAcceptance = await prisma.riskAcceptance.findUnique({ where: { instanceId } });
  if (!riskAcceptance) throw Errors.notFound();

  return prisma.$transaction(async (tx) => {
    await tx.riskAcceptance.update({
      where: { instanceId },
      data: {
        revokedByUserId: actor.id,
        revokedOn: new Date(),
        revokeReason: input.reason.trim(),
        updatedBy: actor.id,
      },
    });

    await tx.affectedClientInstallation.update({
      where: { id: instanceId },
      data: { acceptanceStatus: AcceptanceStatus.Revoked, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Acceptance",
        entityId: instanceId,
        fieldName: "acceptanceStatus",
        oldValue: instance.acceptanceStatus,
        newValue: AcceptanceStatus.Revoked,
        reason: input.reason,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "StatusChange",
        recordType: "RiskAcceptance",
        recordId: riskAcceptance.id,
        previousValue: { acceptanceStatus: instance.acceptanceStatus },
        newValue: { acceptanceStatus: AcceptanceStatus.Revoked, reason: input.reason },
      },
      tx,
    );

    return reevaluateInstanceStatus(instanceId, tx, actor);
  });
}

export async function getAcceptance(instanceId: bigint) {
  const record = await prisma.riskAcceptance.findUnique({
    where: { instanceId },
    include: {
      requestedBy: { select: userSummarySelect },
      approvedBy: { select: userSummarySelect },
      revokedBy: { select: userSummarySelect },
    },
  });
  if (!record) throw Errors.notFound();
  return record;
}

// FR-NFX / BR-016: no cron infrastructure exists yet (same honest deferral
// as Step 3's overdue flag), so this is a manually-triggered bulk job rather
// than a nightly scheduled one. listOverdueInstances() already treats an
// Active acceptance past its expiresOn as not protecting the instance, so
// this job is about keeping the stored acceptance_status honest for anyone
// reading it directly, not about correctness of the overdue computation.
export async function expireAcceptances(actor: Actor) {
  const today = new Date();
  const expired = await prisma.riskAcceptance.findMany({
    where: {
      instance: { acceptanceStatus: AcceptanceStatus.Active },
      expiresOn: { lt: today },
      isArchived: false,
    },
  });

  const results: { instanceId: string; riskAcceptanceId: string }[] = [];
  for (const riskAcceptance of expired) {
    await prisma.$transaction(async (tx) => {
      await tx.affectedClientInstallation.update({
        where: { id: riskAcceptance.instanceId },
        data: { acceptanceStatus: AcceptanceStatus.Expired, updatedBy: actor.id },
      });

      await tx.statusHistory.create({
        data: {
          entityType: "Acceptance",
          entityId: riskAcceptance.instanceId,
          fieldName: "acceptanceStatus",
          oldValue: AcceptanceStatus.Active,
          newValue: AcceptanceStatus.Expired,
          createdBy: actor.id,
        },
      });

      await writeAuditLog(
        {
          userId: actor.id,
          userName: actor.username,
          moduleCode: MODULE_CODE,
          action: "StatusChange",
          recordType: "RiskAcceptance",
          recordId: riskAcceptance.id,
          previousValue: { acceptanceStatus: AcceptanceStatus.Active },
          newValue: { acceptanceStatus: AcceptanceStatus.Expired },
        },
        tx,
      );

      await reevaluateInstanceStatus(riskAcceptance.instanceId, tx, actor);
    });
    results.push({ instanceId: riskAcceptance.instanceId.toString(), riskAcceptanceId: riskAcceptance.id.toString() });
  }

  return { expiredCount: results.length, expired: results };
}
