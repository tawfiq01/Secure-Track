import { FixationStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { assertProductAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "FR-REM";

// FR-REM: a vulnerability has at most one remediation record — who is fixing
// it, by when, and which release it ships in. Distinct from
// vulnerabilities.fixationStatus, which is the lifecycle state itself; this
// is the supporting detail around that lifecycle (assignee, dates, root
// cause), upserted as the work progresses.
export interface AssignRemediationInput {
  assignedToUserId: string;
  assignedOn?: string;
  plannedFixDate?: string;
  fixVersionId?: string;
  fixDescription?: string;
  rootCause?: string;
}

export async function assignRemediation(vulnerabilityId: bigint, input: AssignRemediationInput, actor: Actor) {
  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
  await assertProductAccess(vulnerability.productId, actor);
  if (vulnerability.fixationStatus === FixationStatus.FalsePositive || vulnerability.fixationStatus === FixationStatus.NonFixable) {
    throw Errors.invalidValue("This vulnerability is marked false positive or non-fixable; there is nothing to remediate");
  }

  let fixVersionId: bigint | undefined;
  if (input.fixVersionId) {
    fixVersionId = BigInt(input.fixVersionId);
    const version = await prisma.productVersion.findUnique({ where: { id: fixVersionId } });
    if (!version || version.isArchived) throw Errors.notFound();
    if (version.productId !== vulnerability.productId) {
      throw Errors.invalidValue("The fix version must belong to the same product as the vulnerability");
    }
  }

  const assignedToUserId = BigInt(input.assignedToUserId);
  const assignedOn = input.assignedOn ? new Date(input.assignedOn) : new Date();
  const plannedFixDate = input.plannedFixDate ? new Date(input.plannedFixDate) : undefined;

  const existing = await prisma.remediationRecord.findUnique({ where: { vulnerabilityId } });
  const record = existing
    ? await prisma.remediationRecord.update({
        where: { vulnerabilityId },
        data: {
          assignedToUserId,
          assignedOn,
          plannedFixDate,
          fixVersionId,
          fixDescription: input.fixDescription,
          rootCause: input.rootCause,
          updatedBy: actor.id,
        },
      })
    : await prisma.remediationRecord.create({
        data: {
          vulnerabilityId,
          assignedToUserId,
          assignedOn,
          plannedFixDate,
          fixVersionId,
          fixDescription: input.fixDescription,
          rootCause: input.rootCause,
          createdBy: actor.id,
        },
      });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: existing ? "Update" : "Create",
    recordType: "RemediationRecord",
    recordId: record.id,
    newValue: { vulnerabilityId: vulnerabilityId.toString(), assignedToUserId: assignedToUserId.toString(), fixVersionId: fixVersionId?.toString() },
  });

  return record;
}

export async function getRemediation(vulnerabilityId: bigint) {
  const record = await prisma.remediationRecord.findUnique({
    where: { vulnerabilityId },
    include: {
      // Never the whole User row here: it carries passwordHash/mfaSecretEnc.
      assignedTo: { select: { id: true, username: true, displayName: true, email: true } },
      fixVersion: true,
    },
  });
  if (!record) throw Errors.notFound();
  return record;
}
