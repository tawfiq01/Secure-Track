import { NotificationType } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { assertActiveUser } from "../../lib/users.js";
import { assertInstallationAccess, assertOwnerOrAdmin, assertProductAccess } from "../../lib/productAccess.js";
import { notify } from "../notifications/notifications.service.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "FR-OWN";

// FR-OWN (Step 6): reassigning a vulnerability's owner after creation.
// createVulnerability (Step 3) only ever sets owner_user_id once, at
// creation; there was no way to hand it off afterward, and no audit trail
// of who owned it when. Both gaps are closed here the same way every other
// status/field change in this codebase is: a status_history row plus an
// audit log entry, in the same transaction as the update.
export async function reassignVulnerabilityOwner(vulnerabilityId: bigint, newOwnerUserId: bigint, actor: Actor) {
  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
  await assertProductAccess(vulnerability.productId, actor);
  await assertActiveUser(newOwnerUserId);

  if (vulnerability.ownerUserId === newOwnerUserId) return vulnerability;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.vulnerability.update({
      where: { id: vulnerabilityId },
      data: { ownerUserId: newOwnerUserId, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Vulnerability",
        entityId: vulnerabilityId,
        fieldName: "ownerUserId",
        oldValue: vulnerability.ownerUserId?.toString() ?? null,
        newValue: newOwnerUserId.toString(),
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Update",
        recordType: "Vulnerability",
        recordId: vulnerabilityId,
        previousValue: { ownerUserId: vulnerability.ownerUserId?.toString() ?? null },
        newValue: { ownerUserId: newOwnerUserId.toString() },
      },
      tx,
    );

    // Closes the same gap identifyAffectedInstallations' own auto-assign
    // closed: handing off ownership previously never told the new owner —
    // they'd only find out by chance. Points at the vulnerability itself, the
    // notification centre's click-through target (NotificationsPage.tsx).
    await notify(tx, {
      recipientUserId: newOwnerUserId,
      notificationType: NotificationType.Assignment,
      message: `${vulnerability.vulnerabilityCode}: assigned to you as owner`,
      relatedRecordType: "Vulnerability",
      relatedRecordId: vulnerabilityId,
      createdBy: actor.id,
    });

    return updated;
  });
}

// FR-OWN: a product's security owner (Product.ownerUserId) — set once, at
// creation (products.service.ts's createProduct, one of its 4 mandatory
// Quick Add fields), with no way to hand it off afterward until now, and no
// record of who held it when. Same status_history + audit-log pattern as
// reassignVulnerabilityOwner/assignInstanceOwner above. Distinct from
// Product.technicalLeadId (an engineering contact, not a security
// accountability role) — that field still has no reassignment endpoint of
// its own, only this one.
export async function reassignProductOwner(productId: bigint, newOwnerUserId: bigint, actor: Actor) {
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product || product.isArchived) throw Errors.notFound();
  await assertOwnerOrAdmin(product.ownerUserId, actor);
  await assertActiveUser(newOwnerUserId);

  if (product.ownerUserId === newOwnerUserId) return product;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id: productId },
      data: { ownerUserId: newOwnerUserId, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Product",
        entityId: productId,
        fieldName: "ownerUserId",
        oldValue: product.ownerUserId?.toString() ?? null,
        newValue: newOwnerUserId.toString(),
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Update",
        recordType: "Product",
        recordId: productId,
        previousValue: { ownerUserId: product.ownerUserId?.toString() ?? null },
        newValue: { ownerUserId: newOwnerUserId.toString() },
      },
      tx,
    );

    return updated;
  });
}

// FR-OWN: who is accountable for *this client's* instance day to day —
// distinct from the vulnerability's own owner (which may be a different
// person, e.g. a product security lead vs. the account's day-to-day
// contact) and from remediation_records.assigned_to_user_id (who is doing
// the actual fix).
export async function assignInstanceOwner(instanceId: bigint, newOwnerUserId: bigint, actor: Actor) {
  const instance = await prisma.affectedClientInstallation.findUnique({
    where: { id: instanceId },
    include: { vulnerability: { select: { id: true, vulnerabilityCode: true } } },
  });
  if (!instance || instance.isArchived) throw Errors.notFound();
  await assertInstallationAccess(instance.installationId, actor);
  await assertActiveUser(newOwnerUserId);

  if (instance.ownerUserId === newOwnerUserId) return instance;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.affectedClientInstallation.update({
      where: { id: instanceId },
      data: { ownerUserId: newOwnerUserId, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Instance",
        entityId: instanceId,
        fieldName: "ownerUserId",
        oldValue: instance.ownerUserId?.toString() ?? null,
        newValue: newOwnerUserId.toString(),
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Update",
        recordType: "AffectedClientInstallation",
        recordId: instanceId,
        previousValue: { ownerUserId: instance.ownerUserId?.toString() ?? null },
        newValue: { ownerUserId: newOwnerUserId.toString() },
      },
      tx,
    );

    // Same reasoning as reassignVulnerabilityOwner above: links to the
    // vulnerability — there is no standalone instance-detail page.
    await notify(tx, {
      recipientUserId: newOwnerUserId,
      notificationType: NotificationType.Assignment,
      message: `${instance.vulnerability.vulnerabilityCode}: assigned to you as instance owner`,
      relatedRecordType: "Vulnerability",
      relatedRecordId: instance.vulnerability.id,
      createdBy: actor.id,
    });

    return updated;
  });
}
