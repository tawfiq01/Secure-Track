import {
  FindingStatus,
  InstallationStatus,
  StatusHistoryEntityType,
  TestStatus,
  TestType,
  VulnerabilityOrigin,
  VulnerabilitySourceType,
  BusinessCriticality,
  Severity,
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { nextCode } from "../../lib/codeSequence.js";
import { assertTestTransition } from "../../lib/testStatus.js";
import { assertApplicationAccess, assertProductAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";
import * as vulnerabilitiesService from "../vulnerabilities/vulnerabilities.service.js";

const MODULE_CODE = "FR-VAPT";

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

// ---------------------------------------------------------------------------
// FR-VAPT-001: register a test.
// ---------------------------------------------------------------------------
export interface RegisterTestInput {
  title: string;
  testType: TestType;
  applicationId: string;
  productVersionId: string;
  environmentId: string;
  clientId?: string;
  testerName: string;
  testerOrganization?: string;
  startDate: string;
  scopeDescription: string;
}

export async function registerTest(input: RegisterTestInput, actor: Actor) {
  const applicationId = BigInt(input.applicationId);
  const application = await prisma.application.findUnique({ where: { id: applicationId } });
  if (!application || application.isArchived) throw Errors.notFound();
  await assertProductAccess(application.productId, actor);

  const productVersionId = BigInt(input.productVersionId);
  const productVersion = await prisma.productVersion.findUnique({ where: { id: productVersionId } });
  if (!productVersion || productVersion.isArchived) throw Errors.notFound();

  const environmentId = BigInt(input.environmentId);
  const environment = await prisma.environment.findUnique({ where: { id: environmentId } });
  if (!environment || environment.isArchived) throw Errors.notFound();

  // FR-VAPT-001: a client-conducted test must record which client ran it.
  if (input.testType === TestType.ClientVapt && !input.clientId) {
    throw Errors.invalidValue("Give the client that conducted this test");
  }
  let clientId: bigint | undefined;
  if (input.clientId) {
    const client = await prisma.client.findUnique({ where: { id: BigInt(input.clientId) } });
    if (!client || client.isArchived) throw Errors.notFound();
    clientId = client.id;
  }

  return prisma.$transaction(async (tx) => {
    const testCode = await nextCode(tx, "TST");

    const test = await tx.securityTest.create({
      data: {
        testCode,
        title: input.title.trim(),
        testType: input.testType,
        applicationId,
        productVersionId,
        environmentId,
        clientId,
        testerName: input.testerName.trim(),
        testerOrganization: input.testerOrganization?.trim() || undefined,
        startDate: new Date(input.startDate),
        scopeDescription: input.scopeDescription,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "SecurityTest",
        recordId: test.id,
        newValue: { testCode, title: test.title, testType: test.testType },
      },
      tx,
    );

    return test;
  });
}

export interface ListTestsFilter {
  applicationId?: string;
  clientId?: string;
  status?: TestStatus;
  testType?: TestType;
}

export function listTests(filter: ListTestsFilter) {
  return prisma.securityTest.findMany({
    where: {
      isArchived: false,
      applicationId: filter.applicationId ? BigInt(filter.applicationId) : undefined,
      clientId: filter.clientId ? BigInt(filter.clientId) : undefined,
      status: filter.status,
      testType: filter.testType,
    },
    include: {
      application: { include: { product: true } },
      productVersion: true,
      environment: true,
      client: true,
    },
    orderBy: [{ startDate: "desc" }],
  });
}

export async function getTest(id: bigint) {
  const test = await prisma.securityTest.findUnique({
    where: { id },
    include: {
      application: { include: { product: true } },
      productVersion: true,
      environment: true,
      client: true,
      originalTest: true,
      retests: true,
      findings: { include: { vulnerability: { select: { id: true, vulnerabilityCode: true, title: true } } } },
    },
  });
  if (!test || test.isArchived) throw Errors.notFound();

  const timeline = await prisma.statusHistory.findMany({
    where: { entityType: StatusHistoryEntityType.SecurityTest, entityId: id },
    orderBy: { createdAt: "desc" },
  });

  return { ...test, timeline };
}

// ---------------------------------------------------------------------------
// FR-VAPT-002/BR-022: status lifecycle, with validity computed on Completed.
// ---------------------------------------------------------------------------
export interface UpdateTestStatusInput {
  status: TestStatus;
  endDate?: string;
  reportReference?: string;
}

export async function updateTestStatus(id: bigint, input: UpdateTestStatusInput, actor: Actor) {
  const current = await prisma.securityTest.findUnique({
    where: { id },
    include: { application: { include: { product: true } } },
  });
  if (!current || current.isArchived) throw Errors.notFound();
  await assertProductAccess(current.application.productId, actor);
  assertTestTransition(current.status, input.status);

  if (input.status === TestStatus.Completed && (!input.endDate || !input.reportReference?.trim())) {
    throw Errors.testCompletionRequiresEvidence();
  }
  if (input.status === TestStatus.PartiallyTested && !input.endDate) {
    throw Errors.testCompletionRequiresEvidence();
  }

  // BR-022: validity is 12 months, or 6 months when the tested application's
  // product is business-critical. Only a full Completed grants coverage
  // (BR-021) — PartiallyTested never sets validUntil.
  let validUntil: Date | undefined;
  if (input.status === TestStatus.Completed) {
    const months = current.application.product.businessCriticality === BusinessCriticality.Critical ? 6 : 12;
    validUntil = addMonths(new Date(input.endDate!), months);
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.securityTest.update({
      where: { id },
      data: {
        status: input.status,
        endDate: input.endDate ? new Date(input.endDate) : undefined,
        reportReference: input.reportReference?.trim() || undefined,
        validUntil,
        updatedBy: actor.id,
      },
    });

    await tx.statusHistory.create({
      data: {
        entityType: StatusHistoryEntityType.SecurityTest,
        entityId: id,
        fieldName: "status",
        oldValue: current.status,
        newValue: input.status,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "StatusChange",
        recordType: "SecurityTest",
        recordId: id,
        previousValue: { status: current.status },
        newValue: { status: input.status, validUntil },
      },
      tx,
    );

    // FR-VAPT-008: completing a Retest-type test carries its parent test
    // from RetestingRequired to RetestingCompleted, and extends the
    // parent's coverage validity to match. BR-026's hard gate on Step 4's
    // deployment closure is deliberately not wired here (deferred).
    if (input.status === TestStatus.Completed && current.testType === TestType.Retest && current.originalTestId) {
      const original = await tx.securityTest.findUniqueOrThrow({ where: { id: current.originalTestId } });
      await tx.securityTest.update({
        where: { id: current.originalTestId },
        data: { status: TestStatus.RetestingCompleted, validUntil, updatedBy: actor.id },
      });
      await tx.statusHistory.create({
        data: {
          entityType: StatusHistoryEntityType.SecurityTest,
          entityId: current.originalTestId,
          fieldName: "status",
          oldValue: original.status,
          newValue: TestStatus.RetestingCompleted,
          reason: `Retest ${current.testCode} completed`,
          createdBy: actor.id,
        },
      });
    }

    return updated;
  });
}

// ---------------------------------------------------------------------------
// FR-VAPT-008: record a retest against an already-tested application,
// without gating Step 4's closure workflow on it (deferred — see CLAUDE.md).
// ---------------------------------------------------------------------------
export interface RequestRetestInput {
  testerName: string;
  testerOrganization?: string;
  startDate: string;
  scopeDescription?: string;
}

export async function requestRetest(originalTestId: bigint, input: RequestRetestInput, actor: Actor) {
  const original = await prisma.securityTest.findUnique({ where: { id: originalTestId } });
  if (!original || original.isArchived) throw Errors.notFound();
  await assertApplicationAccess(original.applicationId, actor);
  if (original.status !== TestStatus.Completed && original.status !== TestStatus.PartiallyTested) {
    throw Errors.invalidValue("Only a Completed or Partially Tested test can be sent for retest");
  }

  return prisma.$transaction(async (tx) => {
    const testCode = await nextCode(tx, "TST");

    const retest = await tx.securityTest.create({
      data: {
        testCode,
        title: `Retest of ${original.testCode}`,
        testType: TestType.Retest,
        applicationId: original.applicationId,
        productVersionId: original.productVersionId,
        environmentId: original.environmentId,
        clientId: original.clientId,
        testerName: input.testerName.trim(),
        testerOrganization: input.testerOrganization?.trim() || undefined,
        startDate: new Date(input.startDate),
        scopeDescription: input.scopeDescription?.trim() || `Retest of findings from ${original.testCode}`,
        originalTestId: original.id,
        createdBy: actor.id,
      },
    });

    await tx.securityTest.update({
      where: { id: original.id },
      data: { status: TestStatus.RetestingRequired, updatedBy: actor.id },
    });

    await tx.statusHistory.create({
      data: {
        entityType: StatusHistoryEntityType.SecurityTest,
        entityId: original.id,
        fieldName: "status",
        oldValue: original.status,
        newValue: TestStatus.RetestingRequired,
        reason: `Retest ${testCode} opened`,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "SecurityTest",
        recordId: retest.id,
        newValue: { testCode, originalTestId: original.id.toString() },
      },
      tx,
    );

    return retest;
  });
}

// ---------------------------------------------------------------------------
// FR-VAPT-006: findings on a test.
// ---------------------------------------------------------------------------
export interface AddFindingInput {
  findingReference?: string;
  title: string;
  severity: Severity;
  cvssScore?: number;
  location?: string;
  description?: string;
}

export async function addFinding(testId: bigint, input: AddFindingInput, actor: Actor) {
  const test = await prisma.securityTest.findUnique({ where: { id: testId } });
  if (!test || test.isArchived) throw Errors.notFound();
  await assertApplicationAccess(test.applicationId, actor);

  const existingCount = await prisma.securityFinding.count({ where: { securityTestId: testId } });
  const findingReference = input.findingReference?.trim() || `F-${existingCount + 1}`;

  const duplicate = await prisma.securityFinding.findUnique({
    where: { securityTestId_findingReference: { securityTestId: testId, findingReference } },
  });
  if (duplicate) throw Errors.duplicate(`A finding with reference ${findingReference}`);

  const finding = await prisma.securityFinding.create({
    data: {
      securityTestId: testId,
      findingReference,
      title: input.title.trim(),
      severity: input.severity,
      cvssScore: input.cvssScore,
      location: input.location,
      description: input.description,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "SecurityFinding",
    recordId: finding.id,
    newValue: { testId: testId.toString(), findingReference, severity: input.severity },
  });

  return finding;
}

// ---------------------------------------------------------------------------
// FR-VAPT-006: link-or-create. Linking also records a VulnerabilitySource row
// (sourceType = Test) so FR-VUL-006's "every place this was found" includes
// this test, the same way createVulnerabilityFromFinding below does via
// linkFindingToVulnerability.
// ---------------------------------------------------------------------------
export async function linkFindingToVulnerability(findingId: bigint, vulnerabilityId: bigint, actor: Actor) {
  const finding = await prisma.securityFinding.findUnique({
    where: { id: findingId },
    include: { securityTest: true },
  });
  if (!finding || finding.isArchived) throw Errors.notFound();
  await assertApplicationAccess(finding.securityTest.applicationId, actor);

  const vulnerability = await prisma.vulnerability.findUnique({ where: { id: vulnerabilityId } });
  if (!vulnerability || vulnerability.isArchived) throw Errors.notFound();

  return prisma.$transaction(async (tx) => {
    const updated = await tx.securityFinding.update({
      where: { id: findingId },
      data: { vulnerabilityId, status: FindingStatus.Linked, updatedBy: actor.id },
    });

    const existingSource = await tx.vulnerabilitySource.findFirst({
      where: { vulnerabilityId, sourceType: VulnerabilitySourceType.Test, securityTestId: finding.securityTestId },
    });
    if (!existingSource) {
      await tx.vulnerabilitySource.create({
        data: {
          vulnerabilityId,
          sourceType: VulnerabilitySourceType.Test,
          sourceReference: finding.securityTest.testCode,
          securityTestId: finding.securityTestId,
          reportedByName: finding.securityTest.testerName,
          reportedOn: finding.securityTest.startDate,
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
        recordType: "SecurityFinding",
        recordId: findingId,
        newValue: { vulnerabilityId: vulnerabilityId.toString() },
      },
      tx,
    );

    return updated;
  });
}

export interface CreateVulnerabilityFromFindingInput {
  title?: string;
  description: string;
  category: string;
  cveId?: string;
  cweId?: string;
  cvssScore?: number;
  cvssVector?: string;
  exploitKnown?: boolean;
  impactDescription?: string;
  remediationGuidance?: string;
  duplicateOverrideReason?: string;
}

export async function createVulnerabilityFromFinding(
  findingId: bigint,
  input: CreateVulnerabilityFromFindingInput,
  actor: Actor,
) {
  const finding = await prisma.securityFinding.findUnique({
    where: { id: findingId },
    include: { securityTest: { include: { application: true } } },
  });
  if (!finding || finding.isArchived) throw Errors.notFound();
  if (finding.vulnerabilityId) throw Errors.invalidValue("This finding is already linked to a vulnerability");

  const vulnerability = await vulnerabilitiesService.createVulnerability(
    {
      title: input.title?.trim() || finding.title,
      description: input.description,
      category: input.category,
      origin: VulnerabilityOrigin.InternalTest,
      productId: finding.securityTest.application.productId.toString(),
      cveId: input.cveId,
      cweId: input.cweId,
      cvssScore: input.cvssScore ?? (finding.cvssScore !== null ? Number(finding.cvssScore) : undefined),
      cvssVector: input.cvssVector,
      // The tester's own severity assessment always wins over the automatic
      // CVSS-derived band — a finding already carries an expert judgement
      // that createVulnerability's default shouldn't silently override.
      severityOverride: finding.severity,
      severityOverrideReason: `Carried over from finding ${finding.findingReference} on test ${finding.securityTest.testCode}`,
      exploitKnown: input.exploitKnown,
      discoveredOn: finding.securityTest.startDate.toISOString().slice(0, 10),
      impactDescription: input.impactDescription,
      remediationGuidance: input.remediationGuidance,
      duplicateOverrideReason: input.duplicateOverrideReason,
    },
    actor,
  );

  return linkFindingToVulnerability(findingId, vulnerability.id, actor);
}

// ---------------------------------------------------------------------------
// FR-VAPT-003/BR-023: applications with no Completed/PartiallyTested/
// RetestingCompleted test, ever.
// ---------------------------------------------------------------------------
export async function listNeverTested() {
  const applications = await prisma.application.findMany({
    where: { isArchived: false },
    include: { product: true },
  });
  const tested = await prisma.securityTest.findMany({
    where: {
      isArchived: false,
      status: { in: [TestStatus.Completed, TestStatus.PartiallyTested, TestStatus.RetestingCompleted] },
    },
    select: { applicationId: true },
  });
  const testedIds = new Set(tested.map((t) => t.applicationId.toString()));
  return applications.filter((a) => !testedIds.has(a.id.toString()));
}

// ---------------------------------------------------------------------------
// FR-VAPT-004/BR-021/BR-024: coverage gaps. Computed live, the same honest
// deferral as Step 3's overdue check and Step 6's reminders — no nightly job
// pre-computes this.
// ---------------------------------------------------------------------------
export type CoverageGapReason = "NeverTested" | "VersionMismatch" | "Expired";

export async function listCoverageGaps() {
  const installations = await prisma.clientInstallation.findMany({
    where: { isArchived: false, status: InstallationStatus.Active, deployedVersionId: { not: null } },
    include: {
      application: { include: { product: true } },
      environment: true,
      deployedVersion: true,
      client: true,
    },
  });

  const today = new Date();
  const gaps: Array<{
    installationId: string;
    client: { id: string; name: string };
    application: { id: string; name: string };
    environment: { id: string; name: string };
    deployedVersion: { id: string; versionLabel: string } | null;
    reason: CoverageGapReason;
    releasedAfterLastTest: boolean;
    lastTestedOn: Date | null;
    validUntil: Date | null;
  }> = [];

  for (const installation of installations) {
    const matchingCompletedTests = await prisma.securityTest.findMany({
      where: {
        isArchived: false,
        applicationId: installation.applicationId,
        environmentId: installation.environmentId,
        productVersionId: installation.deployedVersionId!,
        status: { in: [TestStatus.Completed, TestStatus.RetestingCompleted] },
      },
      orderBy: { startDate: "desc" },
    });

    const latestMatch = matchingCompletedTests[0] ?? null;
    let reason: CoverageGapReason | null = null;

    if (!latestMatch) {
      const anyTestForApplication = await prisma.securityTest.findFirst({
        where: {
          isArchived: false,
          applicationId: installation.applicationId,
          status: { in: [TestStatus.Completed, TestStatus.PartiallyTested, TestStatus.RetestingCompleted] },
        },
      });
      reason = anyTestForApplication ? "VersionMismatch" : "NeverTested";
    } else if (!latestMatch.validUntil || latestMatch.validUntil < today) {
      reason = "Expired";
    }

    const releasedAfterLastTest = Boolean(
      installation.deployedVersion?.releaseDate &&
        latestMatch &&
        installation.deployedVersion.releaseDate > latestMatch.startDate,
    );

    if (reason || releasedAfterLastTest) {
      gaps.push({
        installationId: installation.id.toString(),
        client: { id: installation.client.id.toString(), name: installation.client.name },
        application: { id: installation.application.id.toString(), name: installation.application.name },
        environment: { id: installation.environment.id.toString(), name: installation.environment.name },
        deployedVersion: installation.deployedVersion
          ? { id: installation.deployedVersion.id.toString(), versionLabel: installation.deployedVersion.versionLabel }
          : null,
        reason: reason ?? "VersionMismatch",
        releasedAfterLastTest,
        lastTestedOn: latestMatch?.startDate ?? null,
        validUntil: latestMatch?.validUntil ?? null,
      });
    }
  }

  return gaps;
}
