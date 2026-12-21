import { FixationStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { assertFixationTransition } from "../../lib/fixation.js";
import { assertProductAccess } from "../../lib/productAccess.js";
import { recomputeClosureStatus } from "../vulnerabilities/vulnerabilities.service.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "FR-REL";

// FR-REL: publishing a release reuses Step 2's ProductVersion as the release
// vehicle (it already carries a release date and release-notes reference —
// that is what a release is) rather than a second, parallel entity. It does
// two things in one transaction: marks this version as a current, supported
// production release (isCurrentStable — not exclusive, see FR-PRD-003's
// deviation note in products.service.ts: different clients can be on
// different versions in production at once), and transitions every
// vulnerability whose remediation is tied to this version and is
// ReadyForRelease into Released (BR-013).
export async function publishRelease(productVersionId: bigint, actor: Actor) {
  const version = await prisma.productVersion.findUnique({ where: { id: productVersionId } });
  if (!version || version.isArchived) throw Errors.notFound();
  await assertProductAccess(version.productId, actor);

  return prisma.$transaction(async (tx) => {
    const releaseDate = version.releaseDate ?? new Date();
    const updatedVersion = await tx.productVersion.update({
      where: { id: productVersionId },
      data: { isCurrentStable: true, releaseDate, updatedBy: actor.id },
    });

    const remediations = await tx.remediationRecord.findMany({
      where: { fixVersionId: productVersionId, isArchived: false },
      include: { vulnerability: true },
    });

    let releasedCount = 0;
    for (const remediation of remediations) {
      if (remediation.vulnerability.fixationStatus !== FixationStatus.ReadyForRelease) continue;
      assertFixationTransition(remediation.vulnerability.fixationStatus, FixationStatus.Released);

      await tx.vulnerability.update({
        where: { id: remediation.vulnerabilityId },
        data: { fixationStatus: FixationStatus.Released, updatedBy: actor.id },
      });
      await tx.statusHistory.create({
        data: {
          entityType: "Vulnerability",
          entityId: remediation.vulnerabilityId,
          fieldName: "fixationStatus",
          oldValue: FixationStatus.ReadyForRelease,
          newValue: FixationStatus.Released,
          reason: `Released in ${updatedVersion.versionLabel}`,
          createdBy: actor.id,
        },
      });
      if (!remediation.actualFixDate) {
        await tx.remediationRecord.update({ where: { id: remediation.id }, data: { actualFixDate: releaseDate } });
      }
      await recomputeClosureStatus(remediation.vulnerabilityId, tx);
      releasedCount++;
    }

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "StatusChange",
        recordType: "ProductVersion",
        recordId: productVersionId,
        newValue: { versionLabel: updatedVersion.versionLabel, releasedVulnerabilities: releasedCount },
      },
      tx,
    );

    return { version: updatedVersion, releasedVulnerabilities: releasedCount };
  });
}
