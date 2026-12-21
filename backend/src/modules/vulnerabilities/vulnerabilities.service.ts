import type { Prisma } from "@prisma/client";
import {
  AcceptanceStatus,
  ClosureStatus,
  ComponentType,
  ConfirmationStatus,
  DeploymentStatus,
  FixationStatus,
  IdentificationMethod,
  InstanceStatus,
  Severity,
  VerificationStatus,
  VulnerabilityOrigin,
  VulnerabilitySourceType,
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { nextCode } from "../../lib/codeSequence.js";
import { severityFromCvss } from "../../lib/severity.js";
import { versionInRange } from "../../lib/versionCompare.js";
import { assertFixationTransition } from "../../lib/fixation.js";
import { assertConfirmationTransition, assertDeploymentTransition, assertVerificationTransition } from "../../lib/deployment.js";
import { resolveTargetDays, addDays } from "../../lib/sla.js";
import { assertInstallationAccess, assertOwnerOrAdmin, assertProductAccess } from "../../lib/productAccess.js";
import { notify } from "../notifications/notifications.service.js";
import { NotificationType } from "@prisma/client";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "FR-VUL";

// ---------------------------------------------------------------------------
// FR-VUL-002 / BR-002: duplicate detection. An exact CVE match is always a
// hit. A CWE + same product + exact (case-insensitive) title match is a
// softer hit — true fuzzy title similarity is out of scope for Step 3, so a
// near-miss title currently slips through; tightening this is future polish,
// not a blocker, since the caller can still find it via search before filing.
// ---------------------------------------------------------------------------
interface DuplicateCandidate {
  id: string;
  vulnerabilityCode: string;
  title: string;
  matchedOn: "cve" | "cwe-and-title";
}

// Exact CVE match is checked separately from (and before) the fuzzy check
// below: DB-I01 enforces at most one non-archived vulnerability per CVE at
// the database level, so an exact match can never be overridden into a
// second row — the only way forward is addSource (link the new sighting to
// the existing master), never duplicateOverrideReason.
async function findExactCveMatch(cveId: string): Promise<DuplicateCandidate | null> {
  const exact = await prisma.vulnerability.findFirst({ where: { cveId, isArchived: false } });
  return exact
    ? { id: exact.id.toString(), vulnerabilityCode: exact.vulnerabilityCode, title: exact.title, matchedOn: "cve" }
    : null;
}

async function findFuzzyDuplicateCandidates(input: {
  cweId?: string;
  productId: bigint;
  title: string;
}): Promise<DuplicateCandidate[]> {
  if (!input.cweId) return [];

  const normalizedTitle = input.title.trim().toLowerCase();
  const sameCwe = await prisma.vulnerability.findMany({
    where: { cweId: input.cweId, productId: input.productId, isArchived: false },
  });
  return sameCwe
    .filter((row) => row.title.trim().toLowerCase() === normalizedTitle)
    .map((row) => ({ id: row.id.toString(), vulnerabilityCode: row.vulnerabilityCode, title: row.title, matchedOn: "cwe-and-title" as const }));
}

// ---------------------------------------------------------------------------
// VULN_CATEGORY lookup (Section 26 lookup_values list_code): admin-managed,
// not a Prisma enum — same BR-009 pattern as TechnologyCategory/DatabaseTypeOption.
// ---------------------------------------------------------------------------
export function listVulnerabilityCategories() {
  return prisma.vulnerabilityCategory.findMany({
    where: { isArchived: false },
    orderBy: { name: "asc" },
  });
}

export async function createVulnerabilityCategory(input: { name: string }, actor: Actor) {
  const category = await prisma.vulnerabilityCategory.create({
    data: { name: input.name.trim(), createdBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "VulnerabilityCategory",
    recordId: category.id,
    newValue: { name: category.name },
  });

  return category;
}

// ---------------------------------------------------------------------------
// FR-VUL-001: Quick Add master vulnerability.
// ---------------------------------------------------------------------------
export interface CreateVulnerabilityInput {
  title: string;
  description: string;
  category: string;
  origin: VulnerabilityOrigin;
  productId: string;
  cveId?: string;
  cweId?: string;
  cvssScore?: number;
  cvssVector?: string;
  severityOverride?: Severity;
  severityOverrideReason?: string;
  exploitKnown?: boolean;
  discoveredOn: string;
  ownerUserId?: string;
  impactDescription?: string;
  remediationGuidance?: string;
  duplicateOverrideReason?: string;
}

export async function createVulnerability(input: CreateVulnerabilityInput, actor: Actor) {
  const productId = BigInt(input.productId);
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product || product.isArchived) throw Errors.notFound();
  await assertOwnerOrAdmin(product.ownerUserId, actor);

  const category = await prisma.vulnerabilityCategory.findFirst({
    where: { name: input.category.trim(), isArchived: false },
  });
  if (!category) {
    throw Errors.invalidValue("Category must be one of the configured vulnerability categories");
  }

  // BR-011: severity derives from CVSS automatically; overriding it (in
  // either direction) requires a reason. Gating "lowering Critical/High needs
  // Security Manager approval" is deferred — RBAC enforcement (BR-040) isn't
  // wired to any route yet, so there is no role to check against.
  if (input.severityOverride && !input.severityOverrideReason?.trim()) {
    throw Errors.overrideReasonRequired();
  }
  const internalSeverity = input.severityOverride ?? severityFromCvss(input.cvssScore);

  // Auto-normalized to uppercase so "cve-2026-0001" and "CVE-2026-0001" are
  // treated as the same identifier by the duplicate check and DB-I01's
  // unique index below — the routes schema's regex already accepts either case.
  const cveId = input.cveId?.trim().toUpperCase() || undefined;
  if (cveId) {
    const exactMatch = await findExactCveMatch(cveId);
    if (exactMatch) {
      throw Errors.duplicate(`A vulnerability with CVE ${cveId} (${exactMatch.vulnerabilityCode})`);
    }
  }
  const fuzzyDuplicates = await findFuzzyDuplicateCandidates({ cweId: input.cweId, productId, title: input.title });
  if (fuzzyDuplicates.length > 0 && !input.duplicateOverrideReason?.trim()) {
    throw Errors.possibleDuplicate(fuzzyDuplicates);
  }

  // BR-015: target date is set at discovery, using the Production SLA as the
  // product-level default — the per-instance due date (which does vary by
  // the installation's actual environment type) is computed separately in
  // identifyAffectedInstallations below.
  const discoveredOn = new Date(input.discoveredOn);
  const targetDays = await resolveTargetDays(internalSeverity, "Production", productId, discoveredOn);
  const targetDate = targetDays ? addDays(discoveredOn, targetDays) : undefined;

  return prisma.$transaction(async (tx) => {
    const vulnerabilityCode = await nextCode(tx, "VUL");

    const vulnerability = await tx.vulnerability.create({
      data: {
        vulnerabilityCode,
        title: input.title.trim(),
        description: input.description,
        cveId,
        cweId: input.cweId?.trim() || undefined,
        category: category.name,
        origin: input.origin,
        productId,
        internalSeverity,
        cvssScore: input.cvssScore,
        cvssVector: input.cvssVector,
        exploitKnown: input.exploitKnown ?? false,
        discoveredOn,
        targetDate,
        // FR-OWN: a new vulnerability starts owned by its product's own
        // security owner (not always the actor — a super admin creating on
        // behalf of a product they don't own shouldn't become its owner) —
        // reassignable afterward via the existing OwnerControl/
        // reassignVulnerabilityOwner path. An explicit ownerUserId still wins.
        ownerUserId: input.ownerUserId ? BigInt(input.ownerUserId) : product.ownerUserId ?? undefined,
        impactDescription: input.impactDescription,
        remediationGuidance: input.remediationGuidance,
        reportedBy: actor.id,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "Vulnerability",
        recordId: vulnerability.id,
        newValue: {
          vulnerabilityCode,
          title: vulnerability.title,
          internalSeverity,
          duplicateOverrideReason: input.duplicateOverrideReason,
        },
      },
      tx,
    );

    return vulnerability;
  });
}

export interface ListVulnerabilitiesFilter {
  productId?: string;
  severity?: Severity;
  fixationStatus?: FixationStatus;
  closureStatus?: ClosureStatus;
  ownerUserId?: string;
  search?: string;
}

export function listVulnerabilities(filter: ListVulnerabilitiesFilter) {
  return prisma.vulnerability.findMany({
    where: {
      isArchived: false,
      productId: filter.productId ? BigInt(filter.productId) : undefined,
      internalSeverity: filter.severity,
      fixationStatus: filter.fixationStatus,
      closureStatus: filter.closureStatus,
      ownerUserId: filter.ownerUserId ? BigInt(filter.ownerUserId) : undefined,
      OR: filter.search
        ? [
            { title: { contains: filter.search, mode: "insensitive" } },
            { vulnerabilityCode: { contains: filter.search, mode: "insensitive" } },
            { cveId: { contains: filter.search, mode: "insensitive" } },
          ]
        : undefined,
    },
    // LIFO by Code: vulnerabilityCode is a zero-padded, strictly increasing
    // per-year sequence (codeSequence.ts), so sorting it desc is equivalent
    // to newest-created-first without needing a separate createdAt sort.
    orderBy: { vulnerabilityCode: "desc" },
  });
}

// FR-VUL-008: detail + timeline.
export async function getVulnerability(id: bigint) {
  const vulnerability = await prisma.vulnerability.findUnique({
    where: { id },
    include: {
      product: true,
      // Never the whole User row here: it carries passwordHash/mfaSecretEnc.
      owner: { select: { id: true, username: true, displayName: true, email: true } },
      sources: { include: { client: true } },
      components: {
        where: { isArchived: false },
        include: { application: true, moduleRef: true, dependency: true, technology: true },
      },
      instances: {
        include: {
          installation: {
            include: {
              client: true,
              environment: true,
              application: true,
              // Governs write access to this instance (assertInstallationAccess) —
              // not always vulnerability.product, since a Technology-type match
              // can land on another product's installation.
              product: { select: { id: true, name: true, ownerUserId: true } },
            },
          },
          // Never the whole User row here: it carries passwordHash/mfaSecretEnc.
          owner: { select: { id: true, username: true, displayName: true, email: true } },
        },
      },
    },
  });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();

  const timeline = await prisma.statusHistory.findMany({
    where: { entityType: "Vulnerability", entityId: id },
    orderBy: { createdAt: "desc" },
  });

  return { ...vulnerability, timeline };
}

// ---------------------------------------------------------------------------
// FR-VUL-003: CVSS / severity.
// ---------------------------------------------------------------------------
export async function updateSeverity(
  id: bigint,
  input: { cvssScore?: number; cvssVector?: string; severityOverride?: Severity; overrideReason?: string },
  actor: Actor,
) {
  const current = await prisma.vulnerability.findUnique({ where: { id } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertProductAccess(current.productId, actor);

  const cvssScore = input.cvssScore ?? (current.cvssScore !== null ? Number(current.cvssScore) : undefined);
  const derivedSeverity = severityFromCvss(cvssScore);

  if (input.severityOverride && input.severityOverride !== derivedSeverity && !input.overrideReason?.trim()) {
    throw Errors.overrideReasonRequired();
  }
  const internalSeverity = input.severityOverride ?? derivedSeverity;

  const updated = await prisma.vulnerability.update({
    where: { id },
    data: {
      cvssScore: input.cvssScore ?? undefined,
      cvssVector: input.cvssVector ?? undefined,
      internalSeverity,
      updatedBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "Vulnerability",
    recordId: id,
    previousValue: { internalSeverity: current.internalSeverity, cvssScore: current.cvssScore?.toString() },
    newValue: { internalSeverity, cvssScore: updated.cvssScore?.toString(), overrideReason: input.overrideReason },
  });

  return updated;
}

// ---------------------------------------------------------------------------
// FR-VUL-008/009: fixation status, validated against BR-013's transition
// table, with a StatusHistory entry and derived closure recompute.
// ---------------------------------------------------------------------------
export async function updateFixationStatus(
  id: bigint,
  input: { status: FixationStatus; reason?: string; fixationDocumentLink?: string },
  actor: Actor,
) {
  const current = await prisma.vulnerability.findUnique({ where: { id } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertProductAccess(current.productId, actor);

  assertFixationTransition(current.fixationStatus, input.status);
  if (input.status === FixationStatus.FalsePositive && !input.reason?.trim()) {
    throw Errors.invalidValue("Give a reason when marking a vulnerability as a false positive");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.vulnerability.update({
      where: { id },
      data: {
        fixationStatus: input.status,
        falsePositiveReason: input.status === FixationStatus.FalsePositive ? input.reason!.trim() : current.falsePositiveReason,
        // Only enabled client-side once status is ReadyForRelease, but kept
        // here rather than overwritten so a link given then still shows
        // once the vulnerability later reaches Released.
        fixationDocumentLink: input.fixationDocumentLink?.trim() || current.fixationDocumentLink,
        updatedBy: actor.id,
      },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Vulnerability",
        entityId: id,
        fieldName: "fixationStatus",
        oldValue: current.fixationStatus,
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
        recordType: "Vulnerability",
        recordId: id,
        previousValue: { fixationStatus: current.fixationStatus },
        newValue: { fixationStatus: input.status },
      },
      tx,
    );

    // FR-REM: a vulnerability can also reach Released directly (a hotfix
    // deployed outside any tracked release) rather than only through
    // releases.service.ts's publishRelease — record the actual fix date
    // either way, same as publishRelease does.
    if (input.status === FixationStatus.Released) {
      await tx.remediationRecord.updateMany({
        where: { vulnerabilityId: id, actualFixDate: null },
        data: { actualFixDate: new Date() },
      });
    }

    await recomputeClosureStatus(id, tx);
    return updated;
  });
}

// ---------------------------------------------------------------------------
// FR-VUL-006: sources. Also how a caller is expected to react to a
// possible-duplicate response from createVulnerability — link the new
// sighting to the existing master instead of filing a second one.
// ---------------------------------------------------------------------------
export interface AddSourceInput {
  sourceType: VulnerabilitySourceType;
  sourceReference: string;
  clientId?: string;
  reportedByName?: string;
  reportedOn: string;
  notes?: string;
}

export async function addSource(vulnerabilityId: bigint, input: AddSourceInput, actor: Actor) {
  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
  await assertProductAccess(vulnerability.productId, actor);

  const source = await prisma.vulnerabilitySource.create({
    data: {
      vulnerabilityId,
      sourceType: input.sourceType,
      sourceReference: input.sourceReference,
      clientId: input.clientId ? BigInt(input.clientId) : undefined,
      reportedByName: input.reportedByName,
      reportedOn: new Date(input.reportedOn),
      notes: input.notes,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "VulnerabilitySource",
    recordId: source.id,
    newValue: { vulnerabilityId: vulnerabilityId.toString(), sourceType: input.sourceType },
  });

  return source;
}

// ---------------------------------------------------------------------------
// FR-VUL-004: affected components, with the BR-010 version range used by
// identifyAffectedInstallations below. Exactly one of application/module/
// dependency/technology id must match componentType — Prisma has no XOR
// constraint, so it's checked here.
// ---------------------------------------------------------------------------
export interface AddAffectedComponentInput {
  componentType: ComponentType;
  applicationId?: string;
  moduleId?: string;
  dependencyId?: string;
  technologyId?: string;
  affectedFrom?: string;
  affectedTo?: string;
  affectedToInclusive?: boolean;
  fixedVersion?: string;
  rangeNote?: string;
}

export async function addAffectedComponent(vulnerabilityId: bigint, input: AddAffectedComponentInput, actor: Actor) {
  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
  await assertProductAccess(vulnerability.productId, actor);

  const idByType: Record<ComponentType, string | undefined> = {
    Application: input.applicationId,
    Module: input.moduleId,
    Dependency: input.dependencyId,
    Technology: input.technologyId,
  };
  const matchingId = idByType[input.componentType];
  if (!matchingId) {
    throw Errors.invalidValue(`${input.componentType} requires its matching id field to be set`);
  }
  const otherIdsSet = Object.entries(idByType).filter(([type, value]) => type !== input.componentType && value);
  if (otherIdsSet.length > 0) {
    throw Errors.invalidValue("Only the id field matching componentType may be set");
  }

  const component = await prisma.affectedComponent.create({
    data: {
      vulnerabilityId,
      componentType: input.componentType,
      applicationId: input.applicationId ? BigInt(input.applicationId) : undefined,
      moduleId: input.moduleId ? BigInt(input.moduleId) : undefined,
      dependencyId: input.dependencyId ? BigInt(input.dependencyId) : undefined,
      technologyId: input.technologyId ? BigInt(input.technologyId) : undefined,
      affectedFrom: input.affectedFrom,
      affectedTo: input.affectedTo,
      affectedToInclusive: input.affectedToInclusive ?? false,
      fixedVersion: input.fixedVersion,
      rangeNote: input.rangeNote,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "AffectedComponent",
    recordId: component.id,
    newValue: { vulnerabilityId: vulnerabilityId.toString(), componentType: input.componentType },
  });

  return component;
}

// BR-042/ADR-07: soft-archive, never hard-delete. A wrongly-added component
// (wrong dependency/technology picked, bad version range) is archived rather
// than removed so the audit trail stays intact; it drops out of the
// "Affected components" list and out of future identify-affected runs, but
// any AffectedClientInstallation it already produced is untouched.
export async function archiveAffectedComponent(vulnerabilityId: bigint, componentId: bigint, actor: Actor) {
  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
  await assertProductAccess(vulnerability.productId, actor);

  const component = await prisma.affectedComponent.findUnique({ where: { id: componentId } });
  if (!component || component.vulnerabilityId !== vulnerabilityId || component.isArchived) throw Errors.notFound();

  const archived = await prisma.affectedComponent.update({
    where: { id: componentId },
    data: { isArchived: true, updatedBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Archive",
    recordType: "AffectedComponent",
    recordId: componentId,
    previousValue: { componentType: component.componentType },
  });

  return archived;
}

// ---------------------------------------------------------------------------
// FR-VUL-005 / BR-010: the identify-affected engine. For each affected
// component, finds every client installation whose actual installed version
// falls in the component's affected range, and upserts one
// affected_client_installations row per match (BR-003: one row per
// installation, never duplicated — the unique constraint on
// (vulnerabilityId, installationId) is also enforced here via upsert so
// re-running identify after adding a component is safe).
// ---------------------------------------------------------------------------
export async function identifyAffectedInstallations(vulnerabilityId: bigint, actor: Actor) {
  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
  await assertProductAccess(vulnerability.productId, actor);

  const components = await prisma.affectedComponent.findMany({
    where: { vulnerabilityId, isArchived: false },
  });

  interface Match {
    installationId: bigint;
    clientId: bigint;
    productId: bigint;
    environmentIsProduction: boolean;
    confirmationRequired: boolean;
  }
  const matches = new Map<string, Match>();

  for (const component of components) {
    const range = { from: component.affectedFrom, to: component.affectedTo, toInclusive: component.affectedToInclusive };

    if (component.componentType === ComponentType.Dependency && component.dependencyId) {
      const rows = await prisma.clientDependencyVersion.findMany({
        where: { dependencyId: component.dependencyId, isArchived: false },
        include: { installation: { include: { environment: true, client: true } } },
      });
      for (const row of rows) {
        if (versionInRange(row.installedVersion, range)) {
          matches.set(row.installationId.toString(), {
            installationId: row.installationId,
            clientId: row.installation.clientId,
            productId: row.installation.productId,
            environmentIsProduction: row.installation.environment.isProduction,
            confirmationRequired: row.installation.client.confirmationRequired,
          });
        }
      }
    } else if (component.componentType === ComponentType.Technology && component.technologyId) {
      const rows = await prisma.installationTechnology.findMany({
        where: { technologyVersion: { technologyId: component.technologyId }, isArchived: false },
        include: { technologyVersion: true, installation: { include: { environment: true, client: true } } },
      });
      for (const row of rows) {
        if (versionInRange(row.technologyVersion.versionLabel, range)) {
          matches.set(row.installationId.toString(), {
            installationId: row.installationId,
            clientId: row.installation.clientId,
            productId: row.installation.productId,
            environmentIsProduction: row.installation.environment.isProduction,
            confirmationRequired: row.installation.client.confirmationRequired,
          });
        }
      }
    } else if (component.componentType === ComponentType.Application && component.applicationId) {
      const rows = await prisma.clientInstallation.findMany({
        where: { applicationId: component.applicationId, isArchived: false },
        include: { environment: true, client: true },
      });
      for (const row of rows) {
        matches.set(row.id.toString(), {
          installationId: row.id,
          clientId: row.clientId,
          productId: row.productId,
          environmentIsProduction: row.environment.isProduction,
          confirmationRequired: row.client.confirmationRequired,
        });
      }
    } else if (component.componentType === ComponentType.Module && component.moduleId) {
      const moduleRow = await prisma.module.findUnique({ where: { id: component.moduleId } });
      if (moduleRow) {
        const rows = await prisma.clientInstallation.findMany({
          where: { applicationId: moduleRow.applicationId, isArchived: false },
          include: { environment: true, client: true },
        });
        for (const row of rows) {
          matches.set(row.id.toString(), {
            installationId: row.id,
            clientId: row.clientId,
            productId: row.productId,
            environmentIsProduction: row.environment.isProduction,
            confirmationRequired: row.client.confirmationRequired,
          });
        }
      }
    }
  }

  const today = new Date();
  const created: bigint[] = [];

  await prisma.$transaction(async (tx) => {
    for (const match of matches.values()) {
      const existing = await tx.affectedClientInstallation.findUnique({
        where: { vulnerabilityId_installationId: { vulnerabilityId, installationId: match.installationId } },
      });
      if (existing) continue;

      const environmentType = match.environmentIsProduction ? "Production" : "NonProduction";
      const targetDays = await resolveTargetDays(vulnerability.internalSeverity, environmentType, vulnerability.productId, today);

      // Auto-own the instance to whichever product actually owns the
      // installation it landed on — not always the vulnerability's own
      // product, since a Technology-type match (above) can span products
      // that happen to share the same technology version. That product's
      // owner is who "takes care of it from there" (FR-OWN), so they get a
      // notification immediately rather than finding out by chance.
      const installationProduct = await tx.product.findUnique({
        where: { id: match.productId },
        select: { ownerUserId: true },
      });
      const ownerUserId = installationProduct?.ownerUserId ?? undefined;

      const instance = await tx.affectedClientInstallation.create({
        data: {
          vulnerabilityId,
          installationId: match.installationId,
          clientId: match.clientId,
          identificationMethod: IdentificationMethod.Auto,
          detectedOn: today,
          dueDate: targetDays ? addDays(today, targetDays) : undefined,
          // BR-006: a client that requires confirmation starts Pending, not
          // NotRequired — otherwise the default would mislabel the dimension
          // even though closure math already treats anything but Confirmed
          // as unsatisfied for such a client.
          confirmationStatus: match.confirmationRequired ? ConfirmationStatus.Pending : ConfirmationStatus.NotRequired,
          ownerUserId,
          createdBy: actor.id,
        },
      });
      created.push(instance.id);

      if (ownerUserId) {
        // Points at the vulnerability itself, not the instance: there is no
        // standalone instance-detail page to link to — the "Affected
        // installations" table on the vulnerability's own page is the only
        // place this instance is ever shown.
        await notify(tx, {
          recipientUserId: ownerUserId,
          notificationType: NotificationType.Assignment,
          message: `${vulnerability.vulnerabilityCode}: new affected instance assigned to you`,
          relatedRecordType: "Vulnerability",
          relatedRecordId: vulnerability.id,
          createdBy: actor.id,
        });
      }
    }

    if (created.length > 0) {
      await writeAuditLog(
        {
          userId: actor.id,
          userName: actor.username,
          moduleCode: MODULE_CODE,
          action: "Create",
          recordType: "AffectedClientInstallation",
          recordId: vulnerabilityId,
          newValue: { identifiedCount: created.length },
        },
        tx,
      );
    }
  });

  return { matched: matches.size, created: created.length };
}

// ---------------------------------------------------------------------------
// FR-VUL-010 (dependency-row source only — checklist/test/client-finding
// sources are deferred until those modules exist): manually attach an
// instance for an installation that identify-affected wouldn't otherwise
// catch, e.g. the installed version is already known unsafe by inspection.
// ---------------------------------------------------------------------------
export async function createInstanceFromDependencyRow(
  vulnerabilityId: bigint,
  clientDependencyVersionId: bigint,
  actor: Actor,
) {
  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();
  await assertProductAccess(vulnerability.productId, actor);

  const row = await prisma.clientDependencyVersion.findUnique({
    where: { id: clientDependencyVersionId },
    include: { installation: { include: { environment: true, client: true } } },
  });
  if (!row) throw Errors.notFound();

  const existing = await prisma.affectedClientInstallation.findUnique({
    where: { vulnerabilityId_installationId: { vulnerabilityId, installationId: row.installationId } },
  });
  if (existing) throw Errors.duplicate("This installation");

  const environmentType = row.installation.environment.isProduction ? "Production" : "NonProduction";
  const today = new Date();
  const targetDays = await resolveTargetDays(vulnerability.internalSeverity, environmentType, vulnerability.productId, today);

  // Same auto-own-to-the-installation's-product-owner treatment as
  // identifyAffectedInstallations above, for consistency between the two
  // instance-creation paths.
  const installationProduct = await prisma.product.findUnique({
    where: { id: row.installation.productId },
    select: { ownerUserId: true },
  });
  const ownerUserId = installationProduct?.ownerUserId ?? undefined;

  const instance = await prisma.$transaction(async (tx) => {
    const created = await tx.affectedClientInstallation.create({
      data: {
        vulnerabilityId,
        installationId: row.installationId,
        clientId: row.installation.clientId,
        identificationMethod: IdentificationMethod.Manual,
        detectedOn: today,
        dueDate: targetDays ? addDays(today, targetDays) : undefined,
        confirmationStatus: row.installation.client.confirmationRequired
          ? ConfirmationStatus.Pending
          : ConfirmationStatus.NotRequired,
        ownerUserId,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "AffectedClientInstallation",
        recordId: created.id,
        newValue: { vulnerabilityId: vulnerabilityId.toString(), source: "dependency-row" },
      },
      tx,
    );

    if (ownerUserId) {
      // Same reasoning as identifyAffectedInstallations above: link to the
      // vulnerability, since that's the only page this instance appears on.
      await notify(tx, {
        recipientUserId: ownerUserId,
        notificationType: NotificationType.Assignment,
        message: `${vulnerability.vulnerabilityCode}: new affected instance assigned to you`,
        relatedRecordType: "Vulnerability",
        relatedRecordId: vulnerability.id,
        createdBy: actor.id,
      });
    }

    return created;
  });

  return instance;
}

// ---------------------------------------------------------------------------
// FR-VUL-011 / BR-014: false positive / not applicable at the instance level
// (distinct from the master-level FalsePositive fixation status — an
// installation can be unaffected even when the vulnerability is real for
// others).
// ---------------------------------------------------------------------------
export async function markInstanceNotApplicable(
  instanceId: bigint,
  input: { status: typeof InstanceStatus.NotAffected | typeof InstanceStatus.FalsePositive; reason: string },
  actor: Actor,
) {
  if (!input.reason.trim()) throw Errors.invalidValue("Give a reason for marking this instance not applicable");

  const current = await prisma.affectedClientInstallation.findUnique({ where: { id: instanceId } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertInstallationAccess(current.installationId, actor);

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.affectedClientInstallation.update({
      where: { id: instanceId },
      data: {
        instanceStatus: input.status,
        applicabilityReason: input.reason.trim(),
        closedOn: new Date(),
        closedBy: actor.id,
        updatedBy: actor.id,
      },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Instance",
        entityId: instanceId,
        fieldName: "instanceStatus",
        oldValue: current.instanceStatus,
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
        recordType: "AffectedClientInstallation",
        recordId: instanceId,
        previousValue: { instanceStatus: current.instanceStatus },
        newValue: { instanceStatus: input.status, reason: input.reason },
      },
      tx,
    );

    await recomputeClosureStatus(current.vulnerabilityId, tx);
    return row;
  });

  return updated;
}

// ---------------------------------------------------------------------------
// FR-VUL-009 / BR-006: an instance closes only once fix, deployment,
// verification and (if the client requires it) confirmation all line up, OR
// a risk acceptance is Active (Step 5, riskAcceptance.service.ts — the only
// place that sets acceptance_status; Step 3's original ungated setter that
// allowed flipping it to Active with no reason or approval is gone). Exported
// so every dimension's own gated setter — deployment.ts's three above, and
// Step 5's risk-acceptance actions — can call this after changing just its
// own dimension, to recompute instanceStatus from all four together.
// ---------------------------------------------------------------------------
export async function reevaluateInstanceStatus(instanceId: bigint, tx: Prisma.TransactionClient, actor: Actor) {
  const current = await tx.affectedClientInstallation.findUniqueOrThrow({
    where: { id: instanceId },
    include: { installation: { include: { client: true } } },
  });

  const deploymentClosed =
    current.deploymentStatus === DeploymentStatus.Verified || current.deploymentStatus === DeploymentStatus.ClientConfirmed;
  const confirmationSatisfied = current.installation.client.confirmationRequired
    ? current.confirmationStatus === ConfirmationStatus.Confirmed
    : current.confirmationStatus !== ConfirmationStatus.Pending;
  const fixClosed = deploymentClosed && current.verificationStatus === VerificationStatus.Passed && confirmationSatisfied;
  const accepted = current.acceptanceStatus === AcceptanceStatus.Active;

  const nextInstanceStatus = accepted ? InstanceStatus.Accepted : fixClosed ? InstanceStatus.Closed : InstanceStatus.Open;
  if (nextInstanceStatus === current.instanceStatus) return current;

  const updated = await tx.affectedClientInstallation.update({
    where: { id: instanceId },
    data: {
      instanceStatus: nextInstanceStatus,
      closedOn: nextInstanceStatus === InstanceStatus.Closed ? new Date() : null,
      closedBy: nextInstanceStatus === InstanceStatus.Closed ? actor.id : null,
    },
  });

  await tx.statusHistory.create({
    data: {
      entityType: "Instance",
      entityId: instanceId,
      fieldName: "instanceStatus",
      oldValue: current.instanceStatus,
      newValue: nextInstanceStatus,
      createdBy: actor.id,
    },
  });

  await recomputeClosureStatus(current.vulnerabilityId, tx);
  return updated;
}

export function assertInstanceWorkflowOpen(current: { instanceStatus: InstanceStatus }) {
  if (current.instanceStatus === InstanceStatus.NotAffected || current.instanceStatus === InstanceStatus.FalsePositive) {
    throw Errors.invalidValue("This instance was marked not applicable; it has no deployment/verification workflow");
  }
}

// FR-DPL
export async function updateDeploymentStatus(
  instanceId: bigint,
  input: { status: DeploymentStatus; scheduledDeploymentDate?: string; notes?: string },
  actor: Actor,
) {
  const current = await prisma.affectedClientInstallation.findUnique({ where: { id: instanceId } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertInstallationAccess(current.installationId, actor);
  assertInstanceWorkflowOpen(current);
  assertDeploymentTransition(current.deploymentStatus, input.status);
  if (input.status === DeploymentStatus.RolledBack && !input.notes?.trim()) {
    throw Errors.invalidValue("Give a reason for rolling back the deployment");
  }

  return prisma.$transaction(async (tx) => {
    await tx.affectedClientInstallation.update({
      where: { id: instanceId },
      data: {
        deploymentStatus: input.status,
        scheduledDeploymentDate: input.scheduledDeploymentDate ? new Date(input.scheduledDeploymentDate) : undefined,
        deploymentNotes: input.notes ?? undefined,
        updatedBy: actor.id,
      },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Instance",
        entityId: instanceId,
        fieldName: "deploymentStatus",
        oldValue: current.deploymentStatus,
        newValue: input.status,
        reason: input.notes,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: "FR-DPL",
        action: "StatusChange",
        recordType: "AffectedClientInstallation",
        recordId: instanceId,
        previousValue: { deploymentStatus: current.deploymentStatus },
        newValue: { deploymentStatus: input.status },
      },
      tx,
    );

    return reevaluateInstanceStatus(instanceId, tx, actor);
  });
}

// FR-VER
export async function updateVerificationStatus(
  instanceId: bigint,
  input: { status: VerificationStatus; evidenceReference?: string },
  actor: Actor,
) {
  const current = await prisma.affectedClientInstallation.findUnique({ where: { id: instanceId } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertInstallationAccess(current.installationId, actor);
  assertInstanceWorkflowOpen(current);
  assertVerificationTransition(current.verificationStatus, input.status);

  const isAttemptOutcome = input.status === VerificationStatus.Passed || input.status === VerificationStatus.Failed;

  return prisma.$transaction(async (tx) => {
    await tx.affectedClientInstallation.update({
      where: { id: instanceId },
      data: {
        verificationStatus: input.status,
        verifiedByUserId: isAttemptOutcome ? actor.id : undefined,
        verifiedOn: isAttemptOutcome ? new Date() : undefined,
        verificationEvidence: input.evidenceReference ?? undefined,
        updatedBy: actor.id,
      },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Instance",
        entityId: instanceId,
        fieldName: "verificationStatus",
        oldValue: current.verificationStatus,
        newValue: input.status,
        reason: input.evidenceReference,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: "FR-VER",
        action: "StatusChange",
        recordType: "AffectedClientInstallation",
        recordId: instanceId,
        previousValue: { verificationStatus: current.verificationStatus },
        newValue: { verificationStatus: input.status, evidenceReference: input.evidenceReference },
      },
      tx,
    );

    return reevaluateInstanceStatus(instanceId, tx, actor);
  });
}

// FR-VUL-009: the client-confirmation dimension of BR-006 closure.
export async function updateConfirmationStatus(instanceId: bigint, status: ConfirmationStatus, actor: Actor) {
  const current = await prisma.affectedClientInstallation.findUnique({ where: { id: instanceId } });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertInstallationAccess(current.installationId, actor);
  assertInstanceWorkflowOpen(current);
  assertConfirmationTransition(current.confirmationStatus, status);

  return prisma.$transaction(async (tx) => {
    await tx.affectedClientInstallation.update({
      where: { id: instanceId },
      data: { confirmationStatus: status, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: "Instance",
        entityId: instanceId,
        fieldName: "confirmationStatus",
        oldValue: current.confirmationStatus,
        newValue: status,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "StatusChange",
        recordType: "AffectedClientInstallation",
        recordId: instanceId,
        previousValue: { confirmationStatus: current.confirmationStatus },
        newValue: { confirmationStatus: status },
      },
      tx,
    );

    return reevaluateInstanceStatus(instanceId, tx, actor);
  });
}

// A vulnerability's closure_status is derived from its instances, not set
// directly: Open while nothing is resolved, PartiallyClosed while some are,
// Closed once every instance is, NotApplicable once the master itself is
// marked FalsePositive or NonFixable.
export async function recomputeClosureStatus(vulnerabilityId: bigint, tx: Prisma.TransactionClient) {
  const vulnerability = await tx.vulnerability.findUniqueOrThrow({ where: { id: vulnerabilityId } });

  if (vulnerability.fixationStatus === FixationStatus.FalsePositive || vulnerability.fixationStatus === FixationStatus.NonFixable) {
    if (vulnerability.closureStatus !== ClosureStatus.NotApplicable) {
      await tx.vulnerability.update({ where: { id: vulnerabilityId }, data: { closureStatus: ClosureStatus.NotApplicable } });
    }
    return;
  }

  const instances = await tx.affectedClientInstallation.findMany({ where: { vulnerabilityId, isArchived: false } });
  const resolvedStatuses: InstanceStatus[] = [InstanceStatus.Closed, InstanceStatus.NotAffected, InstanceStatus.FalsePositive, InstanceStatus.Accepted];
  let closureStatus: ClosureStatus;
  if (instances.length === 0) {
    closureStatus = ClosureStatus.Open;
  } else {
    const resolvedCount = instances.filter((i) => resolvedStatuses.includes(i.instanceStatus)).length;
    closureStatus =
      resolvedCount === instances.length ? ClosureStatus.Closed : resolvedCount === 0 ? ClosureStatus.Open : ClosureStatus.PartiallyClosed;
  }

  if (closureStatus !== vulnerability.closureStatus) {
    await tx.vulnerability.update({ where: { id: vulnerabilityId }, data: { closureStatus } });
  }
}

// ---------------------------------------------------------------------------
// FR-VUL-012 / BR-016: overdue = target date passed, not yet resolved, and
// not protected by a still-valid risk acceptance. Computed live here rather
// than trusting the stored is_overdue column or acceptance_status alone —
// same reasoning as Step 3's overdue check: an Active acceptance whose
// risk_acceptances.expires_on has already passed no longer protects the
// instance even though nobody has called riskAcceptance's expire-check yet
// to flip the stored status to Expired.
// ---------------------------------------------------------------------------
export async function listOverdueInstances() {
  const today = new Date();
  return prisma.affectedClientInstallation.findMany({
    where: {
      isArchived: false,
      dueDate: { lt: today },
      instanceStatus: { notIn: [InstanceStatus.Closed, InstanceStatus.NotAffected, InstanceStatus.FalsePositive] },
      OR: [
        { acceptanceStatus: { not: AcceptanceStatus.Active } },
        { acceptanceStatus: AcceptanceStatus.Active, riskAcceptance: { expiresOn: { lt: today } } },
      ],
    },
    include: {
      vulnerability: true,
      installation: { include: { client: true, application: true, environment: true } },
      riskAcceptance: true,
    },
    orderBy: { dueDate: "asc" },
  });
}
