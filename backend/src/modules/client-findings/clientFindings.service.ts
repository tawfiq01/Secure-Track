import { ClientFindingStatus, Severity, StatusHistoryEntityType, VulnerabilityOrigin, VulnerabilitySourceType } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, Errors } from "../../lib/errors.js";
import { assertClientFindingTransition } from "../../lib/clientFindingStatus.js";
import { assertProductAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";
import * as vulnerabilitiesService from "../vulnerabilities/vulnerabilities.service.js";

const MODULE_CODE = "FR-CRV";

// ---------------------------------------------------------------------------
// FR-CRV-002/BR-002/BR-012: register one client finding, linking to an
// existing vulnerability or creating a new master (origin = ClientReported),
// the same link-or-create reuse pattern vapt.service.ts uses for findings.
// ---------------------------------------------------------------------------
export interface RegisterClientFindingInput {
  clientId: string;
  clientReference: string;
  clientSeverity: Severity;
  reportedOn: string;
  clientDeadline?: string;
  instanceId?: string;
  securityTestId?: string;
  // Link to an existing vulnerability...
  vulnerabilityId?: string;
  // ...or create a new master (all of these required when vulnerabilityId is absent).
  productId?: string;
  title?: string;
  description?: string;
  category?: string;
  cveId?: string;
  cweId?: string;
  cvssScore?: number;
  internalSeverityOverride?: Severity;
  internalSeverityOverrideReason?: string;
  duplicateOverrideReason?: string;
}

export async function registerClientFinding(input: RegisterClientFindingInput, actor: Actor) {
  const clientId = BigInt(input.clientId);
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client || client.isArchived) throw Errors.notFound();

  const reportedOn = new Date(input.reportedOn);
  if (reportedOn.getTime() > Date.now()) {
    throw Errors.invalidValue("The reported date cannot be in the future");
  }

  const clientReference = input.clientReference.trim();
  const existingRef = await prisma.clientFinding.findUnique({
    where: { clientId_clientReference: { clientId, clientReference } },
  });
  if (existingRef) throw Errors.duplicate(`A finding with reference ${clientReference} for this client`);

  let vulnerabilityId: bigint;
  if (input.vulnerabilityId) {
    const vulnerability = await prisma.vulnerability.findUnique({ where: { id: BigInt(input.vulnerabilityId) } });
    if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
    await assertProductAccess(vulnerability.productId, actor);
    vulnerabilityId = vulnerability.id;
  } else {
    if (!input.productId || !input.title || !input.description || !input.category) {
      throw Errors.invalidValue(
        "Give a product, title, description and category to create a new vulnerability for this finding",
      );
    }
    const vulnerability = await vulnerabilitiesService.createVulnerability(
      {
        title: input.title,
        description: input.description,
        category: input.category,
        origin: VulnerabilityOrigin.ClientReported,
        productId: input.productId,
        cveId: input.cveId,
        cweId: input.cweId,
        cvssScore: input.cvssScore,
        severityOverride: input.internalSeverityOverride,
        severityOverrideReason: input.internalSeverityOverrideReason,
        discoveredOn: input.reportedOn,
        duplicateOverrideReason: input.duplicateOverrideReason,
      },
      actor,
    );
    vulnerabilityId = vulnerability.id;
  }

  return prisma.$transaction(async (tx) => {
    const finding = await tx.clientFinding.create({
      data: {
        clientId,
        clientReference,
        vulnerabilityId,
        instanceId: input.instanceId ? BigInt(input.instanceId) : undefined,
        securityTestId: input.securityTestId ? BigInt(input.securityTestId) : undefined,
        clientSeverity: input.clientSeverity,
        clientDeadline: input.clientDeadline ? new Date(input.clientDeadline) : undefined,
        reportedOn,
        createdBy: actor.id,
      },
    });

    await tx.vulnerabilitySource.create({
      data: {
        vulnerabilityId,
        sourceType: VulnerabilitySourceType.ClientReport,
        sourceReference: clientReference,
        clientId,
        clientFindingId: finding.id,
        reportedByName: client.name,
        reportedOn,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "ClientFinding",
        recordId: finding.id,
        newValue: { clientId: clientId.toString(), clientReference, vulnerabilityId: vulnerabilityId.toString() },
      },
      tx,
    );

    return finding;
  });
}

// ---------------------------------------------------------------------------
// FR-CRV-001: "register a client report with many findings at once" — there
// is no separate client_reports table in Section 26's dictionary, so this is
// a bulk create over client_findings sharing the same client/reportedOn, not
// a second entity. Each row is processed independently (like Step 1's
// import_job_errors pattern) so one bad row doesn't block the rest.
// ---------------------------------------------------------------------------
export interface RegisterClientFindingsBulkInput {
  clientId: string;
  reportedOn: string;
  findings: Omit<RegisterClientFindingInput, "clientId" | "reportedOn">[];
}

export type BulkClientFindingResult =
  | { clientReference: string; success: true; finding: Awaited<ReturnType<typeof registerClientFinding>> }
  | { clientReference: string; success: false; error: string };

export async function registerClientFindingsBulk(
  input: RegisterClientFindingsBulkInput,
  actor: Actor,
): Promise<BulkClientFindingResult[]> {
  const results: BulkClientFindingResult[] = [];
  for (const item of input.findings) {
    try {
      const finding = await registerClientFinding(
        { ...item, clientId: input.clientId, reportedOn: input.reportedOn },
        actor,
      );
      results.push({ clientReference: item.clientReference, success: true, finding });
    } catch (err) {
      results.push({
        clientReference: item.clientReference,
        success: false,
        error: err instanceof AppError ? err.message : "Could not register this finding",
      });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// FR-CRV-008: list, with FR-CRV-004's deadline math computed live (same
// honest deferral as Step 3/5/6's overdue checks — no nightly job).
// ---------------------------------------------------------------------------
export interface ListClientFindingsFilter {
  clientId?: string;
  status?: ClientFindingStatus;
  search?: string;
}

export async function listClientFindings(filter: ListClientFindingsFilter) {
  const findings = await prisma.clientFinding.findMany({
    where: {
      isArchived: false,
      clientId: filter.clientId ? BigInt(filter.clientId) : undefined,
      status: filter.status,
      OR: filter.search
        ? [
            { clientReference: { contains: filter.search, mode: "insensitive" } },
            { vulnerability: { title: { contains: filter.search, mode: "insensitive" } } },
          ]
        : undefined,
    },
    include: {
      client: { select: { id: true, name: true, code: true } },
      vulnerability: { select: { id: true, vulnerabilityCode: true, title: true, internalSeverity: true } },
    },
    orderBy: [{ reportedOn: "desc" }],
  });

  const today = Date.now();
  return findings.map((finding) => ({
    ...finding,
    daysRemaining: finding.clientDeadline ? Math.ceil((finding.clientDeadline.getTime() - today) / 86_400_000) : null,
    isOverdue: Boolean(
      finding.clientDeadline &&
        finding.clientDeadline.getTime() < today &&
        finding.status !== ClientFindingStatus.Closed &&
        finding.status !== ClientFindingStatus.Rejected,
    ),
  }));
}

export async function getClientFinding(id: bigint) {
  const finding = await prisma.clientFinding.findUnique({
    where: { id },
    include: {
      client: true,
      vulnerability: true,
      instance: { include: { installation: { include: { environment: true } } } },
      securityTest: true,
    },
  });
  if (!finding || finding.isArchived) throw Errors.notFound();

  const timeline = await prisma.statusHistory.findMany({
    where: { entityType: StatusHistoryEntityType.ClientFinding, entityId: id },
    orderBy: { createdAt: "desc" },
  });

  return { ...finding, timeline };
}

// ---------------------------------------------------------------------------
// FR-CRV-003: dispute workflow.
// ---------------------------------------------------------------------------
export async function disputeClientFinding(id: bigint, reason: string, actor: Actor) {
  if (!reason.trim()) throw Errors.findingDisputeReasonRequired();

  const current = await prisma.clientFinding.findUnique({ where: { id }, include: { vulnerability: { select: { productId: true } } } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertProductAccess(current.vulnerability.productId, actor);
  assertClientFindingTransition(current.status, ClientFindingStatus.Disputed);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.clientFinding.update({
      where: { id },
      data: { status: ClientFindingStatus.Disputed, disputeReason: reason.trim(), updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: StatusHistoryEntityType.ClientFinding,
        entityId: id,
        fieldName: "status",
        oldValue: current.status,
        newValue: ClientFindingStatus.Disputed,
        reason: reason.trim(),
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "StatusChange",
        recordType: "ClientFinding",
        recordId: id,
        previousValue: { status: current.status },
        newValue: { status: ClientFindingStatus.Disputed },
      },
      tx,
    );

    return updated;
  });
}

// ---------------------------------------------------------------------------
// FR-CRV-005: the rest of the lifecycle. Closed is handled separately by
// closeClientFinding below, since it carries BR-006/FR-CRV-007's extra data
// requirements, not just a transition.
// ---------------------------------------------------------------------------
export async function updateStatus(id: bigint, input: { status: ClientFindingStatus; reason?: string }, actor: Actor) {
  if (input.status === ClientFindingStatus.Closed) {
    throw Errors.invalidValue("Use the close action to close a finding");
  }
  if (input.status === ClientFindingStatus.Disputed) {
    return disputeClientFinding(id, input.reason ?? "", actor);
  }

  const current = await prisma.clientFinding.findUnique({ where: { id }, include: { vulnerability: { select: { productId: true } } } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertProductAccess(current.vulnerability.productId, actor);
  assertClientFindingTransition(current.status, input.status);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.clientFinding.update({
      where: { id },
      data: { status: input.status, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: StatusHistoryEntityType.ClientFinding,
        entityId: id,
        fieldName: "status",
        oldValue: current.status,
        newValue: input.status,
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
        recordType: "ClientFinding",
        recordId: id,
        previousValue: { status: current.status },
        newValue: { status: input.status },
      },
      tx,
    );

    return updated;
  });
}

// ---------------------------------------------------------------------------
// FR-CRV-007/BR-006: closure needs evidence always, and the client's own
// confirmation when clients.confirmation_required (same flag Step 2 added
// and Step 3/5 already gate instance closure on).
// ---------------------------------------------------------------------------
export async function closeClientFinding(
  id: bigint,
  input: { closureEvidenceReference: string; clientConfirmedOn?: string },
  actor: Actor,
) {
  const current = await prisma.clientFinding.findUnique({
    where: { id },
    include: { client: true, vulnerability: { select: { productId: true } } },
  });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertProductAccess(current.vulnerability.productId, actor);
  assertClientFindingTransition(current.status, ClientFindingStatus.Closed);

  if (!input.closureEvidenceReference?.trim()) throw Errors.closureEvidenceRequired();
  if (current.client.confirmationRequired && !input.clientConfirmedOn) {
    throw Errors.clientConfirmationRequired();
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.clientFinding.update({
      where: { id },
      data: {
        status: ClientFindingStatus.Closed,
        closureEvidenceReference: input.closureEvidenceReference.trim(),
        clientConfirmedOn: input.clientConfirmedOn ? new Date(input.clientConfirmedOn) : undefined,
        updatedBy: actor.id,
      },
    });

    await tx.statusHistory.create({
      data: {
        entityType: StatusHistoryEntityType.ClientFinding,
        entityId: id,
        fieldName: "status",
        oldValue: current.status,
        newValue: ClientFindingStatus.Closed,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "StatusChange",
        recordType: "ClientFinding",
        recordId: id,
        previousValue: { status: current.status },
        newValue: { status: ClientFindingStatus.Closed, closureEvidenceReference: input.closureEvidenceReference },
      },
      tx,
    );

    return updated;
  });
}
