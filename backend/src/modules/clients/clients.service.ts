import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { normalizeCode } from "../../lib/codes.js";
import { Errors } from "../../lib/errors.js";
import { compareAgainstBaseline } from "../../lib/versionCompare.js";
import type { Actor } from "../../lib/actor.js";
import type { ClientProductSupportStatus, ClientStatus, HostingType } from "@prisma/client";

const MODULE_CODE = "FR-CLT";

// FR-CLT-001: Quick Add client.
export interface CreateClientInput {
  name: string;
  code: string;
  clientCategory: string;
  relationshipOwnerId?: string;
  country?: string;
  securityContactName?: string;
  securityContactEmail?: string;
  confirmationRequired?: boolean;
  contractReference?: string;
}

export async function createClient(input: CreateClientInput, actor: Actor) {
  const code = normalizeCode(input.code);

  const client = await prisma.client.create({
    data: {
      code,
      name: input.name.trim(),
      clientCategory: input.clientCategory,
      relationshipOwnerId: input.relationshipOwnerId ? BigInt(input.relationshipOwnerId) : undefined,
      country: input.country,
      securityContactName: input.securityContactName,
      securityContactEmail: input.securityContactEmail,
      confirmationRequired: input.confirmationRequired,
      contractReference: input.contractReference,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "Client",
    recordId: client.id,
    newValue: { code: client.code, name: client.name },
  });

  return client;
}

export interface ListClientsFilter {
  search?: string;
  status?: ClientStatus;
  // Database Permissions' "Register database instance" form (and anywhere
  // else that needs "clients licensed to a product this actor owns"):
  // narrows to clients with at least one non-archived ClientProduct against
  // one of these products. Frontend-driven scoping only — listClients
  // itself stays a plain read, same as every other list in the app.
  productIds?: bigint[];
}

export function listClients(filter: ListClientsFilter) {
  return prisma.client.findMany({
    where: {
      isArchived: false,
      status: filter.status,
      OR: filter.search
        ? [
            { name: { contains: filter.search, mode: "insensitive" } },
            { code: { contains: filter.search, mode: "insensitive" } },
          ]
        : undefined,
      clientProducts: filter.productIds
        ? { some: { isArchived: false, productId: { in: filter.productIds } } }
        : undefined,
    },
    orderBy: { name: "asc" },
  });
}

// FR-CLT-006 (partial — the full "client 360" with vulnerabilities/tests
// comes once those modules exist in later steps).
export async function getClient(id: bigint) {
  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      clientProducts: { where: { isArchived: false }, include: { product: true } },
      installations: {
        where: { isArchived: false },
        include: { application: true, environment: true, deployedVersion: true },
      },
    },
  });
  if (!client || client.isArchived) throw Errors.notFound();
  return client;
}

export interface CreateInstallationInput {
  applicationId: string;
  environmentId: string;
  deployedVersionId?: string;
  hostingType?: HostingType;
  baseUrl?: string;
  goLiveDate?: string;
  supportOwnerId?: string;
}

// FR-CLT-002/003 + BR-008: assigning a product to a client is implicit here —
// creating the first installation for one of the product's applications
// creates (or reuses) the client_products row, then copies the application's
// technology and dependency baseline into the installation exactly once,
// marked Inherited. Later baseline changes never touch these copied rows
// (BR-008's "later baseline changes never overwrite overrides" — true here
// too, since this only runs at installation creation).
export async function createInstallation(clientId: bigint, input: CreateInstallationInput, actor: Actor) {
  const application = await prisma.application.findUnique({
    where: { id: BigInt(input.applicationId) },
  });
  if (!application || application.isArchived) throw Errors.notFound();

  return prisma.$transaction(async (tx) => {
    await tx.clientProduct.upsert({
      where: { clientId_productId: { clientId, productId: application.productId } },
      update: {},
      create: {
        clientId,
        productId: application.productId,
        supportStatus: "Active",
        createdBy: actor.id,
      },
    });

    const installation = await tx.clientInstallation.create({
      data: {
        clientId,
        productId: application.productId,
        applicationId: application.id,
        environmentId: BigInt(input.environmentId),
        deployedVersionId: input.deployedVersionId ? BigInt(input.deployedVersionId) : undefined,
        hostingType: input.hostingType,
        baseUrl: input.baseUrl,
        goLiveDate: input.goLiveDate ? new Date(input.goLiveDate) : undefined,
        supportOwnerId: input.supportOwnerId ? BigInt(input.supportOwnerId) : undefined,
        status: "Active",
        createdBy: actor.id,
      },
    });

    // BR-008 + the per-version stack: a version-agnostic baseline row
    // (productVersionId null) always inherits; a row scoped to one specific
    // ProductVersion only inherits when this installation is deployed at
    // that exact version.
    const deployedVersionId = input.deployedVersionId ? BigInt(input.deployedVersionId) : null;
    const baselineTechnologies = await tx.applicationTechnology.findMany({
      where: {
        applicationId: application.id,
        isArchived: false,
        OR: [{ productVersionId: null }, ...(deployedVersionId ? [{ productVersionId: deployedVersionId }] : [])],
      },
    });
    if (baselineTechnologies.length > 0) {
      await tx.installationTechnology.createMany({
        data: baselineTechnologies.map((row) => ({
          installationId: installation.id,
          technologyVersionId: row.technologyVersionId,
          source: "Inherited" as const,
          createdBy: actor.id,
        })),
      });
    }

    const baselineDependencies = await tx.applicationDependency.findMany({
      where: { applicationId: application.id, isArchived: false },
    });
    if (baselineDependencies.length > 0) {
      await tx.clientDependencyVersion.createMany({
        data: baselineDependencies.map((row) => ({
          installationId: installation.id,
          dependencyId: row.dependencyId,
          installedVersion: row.baselineVersion,
          source: "Inherited" as const,
          comparisonStatus: "Equal" as const,
          createdBy: actor.id,
        })),
      });
    }

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "ClientInstallation",
        recordId: installation.id,
        newValue: {
          applicationId: installation.applicationId.toString(),
          environmentId: installation.environmentId.toString(),
          technologiesInherited: baselineTechnologies.length,
          dependenciesInherited: baselineDependencies.length,
        },
      },
      tx,
    );

    return tx.clientInstallation.findUniqueOrThrow({
      where: { id: installation.id },
      include: { installationTechnologies: true, dependencyVersions: true },
    });
  });
}

// FR-CLT-002/003: editing the client-product link itself (contract
// reference, start date, support status) — separate from installations,
// which track where/how the product is actually deployed.
export interface UpdateClientProductInput {
  contractReference?: string;
  startDate?: string;
  supportStatus?: ClientProductSupportStatus;
}

export async function updateClientProduct(clientId: bigint, clientProductId: bigint, input: UpdateClientProductInput, actor: Actor) {
  const current = await prisma.clientProduct.findUnique({ where: { id: clientProductId } });
  if (!current || current.clientId !== clientId || current.isArchived) throw Errors.notFound();

  const updated = await prisma.clientProduct.update({
    where: { id: clientProductId },
    data: {
      contractReference: input.contractReference,
      startDate: input.startDate ? new Date(input.startDate) : undefined,
      supportStatus: input.supportStatus,
      updatedBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "ClientProduct",
    recordId: clientProductId,
    previousValue: { contractReference: current.contractReference, supportStatus: current.supportStatus },
    newValue: { contractReference: updated.contractReference, supportStatus: updated.supportStatus },
  });

  return updated;
}

// BR-042/ADR-07: soft-archive, never hard-delete. Blocked while the client
// still has an active installation of this product — unassigning the
// product out from under a live installation would leave that installation
// pointing at a product the client is no longer recorded as licensing.
export async function archiveClientProduct(clientId: bigint, clientProductId: bigint, actor: Actor) {
  const current = await prisma.clientProduct.findUnique({ where: { id: clientProductId } });
  if (!current || current.clientId !== clientId || current.isArchived) throw Errors.notFound();

  const activeInstallations = await prisma.clientInstallation.count({
    where: { clientId, productId: current.productId, isArchived: false, status: { not: "Decommissioned" } },
  });
  if (activeInstallations > 0) {
    throw Errors.archiveBlocked(`${activeInstallations} active installation(s) of this product still exist for this client`);
  }

  const archived = await prisma.clientProduct.update({
    where: { id: clientProductId },
    data: { isArchived: true, updatedBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Archive",
    recordType: "ClientProduct",
    recordId: clientProductId,
  });

  return archived;
}

export async function getInstallation(id: bigint) {
  const installation = await prisma.clientInstallation.findUnique({
    where: { id },
    include: {
      client: true,
      application: true,
      environment: true,
      deployedVersion: true,
      installationTechnologies: { include: { technologyVersion: { include: { technology: true } } } },
      dependencyVersions: { include: { dependency: true } },
    },
  });
  if (!installation || installation.isArchived) throw Errors.notFound();
  return installation;
}

// FR-CLT-005: override a technology version on one installation without
// changing the application baseline. The replacement must be a version of
// the *same* technology — swapping Node.js 18 for PostgreSQL 15 on the same
// row makes no sense and would corrupt later compliance reporting.
export async function overrideInstallationTechnology(
  rowId: bigint,
  input: { technologyVersionId: string; overrideReason: string },
  actor: Actor,
) {
  if (!input.overrideReason.trim()) throw Errors.overrideReasonRequired();

  const current = await prisma.installationTechnology.findUnique({
    where: { id: rowId },
    include: { technologyVersion: true },
  });
  if (!current) throw Errors.notFound();

  const replacement = await prisma.technologyVersion.findUnique({
    where: { id: BigInt(input.technologyVersionId) },
  });
  if (!replacement) throw Errors.notFound();
  if (replacement.technologyId !== current.technologyVersion.technologyId) {
    throw Errors.invalidValue("The replacement must be a version of the same technology");
  }

  const updated = await prisma.installationTechnology.update({
    where: { id: rowId },
    data: {
      technologyVersionId: replacement.id,
      source: "Overridden",
      overrideReason: input.overrideReason.trim(),
      verifiedOn: new Date(),
      updatedBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "InstallationTechnology",
    recordId: rowId,
    previousValue: { technologyVersionId: current.technologyVersionId.toString() },
    newValue: { technologyVersionId: replacement.id.toString(), overrideReason: input.overrideReason },
  });

  return updated;
}

// FR-CLT-005: "Reset to baseline" — only meaningful if the application still
// has a baseline row for this technology.
export async function resetInstallationTechnologyToBaseline(rowId: bigint, actor: Actor) {
  const current = await prisma.installationTechnology.findUnique({
    where: { id: rowId },
    include: { technologyVersion: true, installation: true },
  });
  if (!current) throw Errors.notFound();

  const baseline = await prisma.applicationTechnology.findFirst({
    where: {
      applicationId: current.installation.applicationId,
      isArchived: false,
      technologyVersion: { technologyId: current.technologyVersion.technologyId },
    },
  });
  if (!baseline) {
    throw Errors.invalidValue("The application no longer has a baseline for this technology");
  }

  const updated = await prisma.installationTechnology.update({
    where: { id: rowId },
    data: {
      technologyVersionId: baseline.technologyVersionId,
      source: "Inherited",
      overrideReason: null,
      updatedBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "InstallationTechnology",
    recordId: rowId,
    newValue: { reset: true, technologyVersionId: baseline.technologyVersionId.toString() },
  });

  return updated;
}

// FR-DEP-003 equivalent for dependency versions: installed_version is free
// text (not a catalog row), so the "same identity" check is implicit — the
// dependencyId on the row never changes, only the version string. BR-010's
// Outdated/Newer/Equal comparison (versionCompare.ts) runs against the
// application's current baseline for this dependency, if one still exists.
export async function overrideClientDependencyVersion(
  rowId: bigint,
  input: { installedVersion: string; overrideReason: string },
  actor: Actor,
) {
  if (!input.overrideReason.trim()) throw Errors.overrideReasonRequired();

  const current = await prisma.clientDependencyVersion.findUnique({
    where: { id: rowId },
    include: { installation: true },
  });
  if (!current) throw Errors.notFound();

  const baseline = await prisma.applicationDependency.findUnique({
    where: {
      applicationId_dependencyId: {
        applicationId: current.installation.applicationId,
        dependencyId: current.dependencyId,
      },
    },
  });

  const installedVersion = input.installedVersion.trim();
  const updated = await prisma.clientDependencyVersion.update({
    where: { id: rowId },
    data: {
      installedVersion,
      source: "Overridden",
      overrideReason: input.overrideReason.trim(),
      comparisonStatus: compareAgainstBaseline(installedVersion, baseline?.baselineVersion),
      lastCheckedOn: new Date(),
      updatedBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "ClientDependencyVersion",
    recordId: rowId,
    previousValue: { installedVersion: current.installedVersion },
    newValue: { installedVersion: updated.installedVersion, overrideReason: input.overrideReason },
  });

  return updated;
}

export async function resetClientDependencyVersion(rowId: bigint, actor: Actor) {
  const current = await prisma.clientDependencyVersion.findUnique({
    where: { id: rowId },
    include: { installation: true },
  });
  if (!current) throw Errors.notFound();

  const baseline = await prisma.applicationDependency.findUnique({
    where: {
      applicationId_dependencyId: {
        applicationId: current.installation.applicationId,
        dependencyId: current.dependencyId,
      },
    },
  });
  if (!baseline) {
    throw Errors.invalidValue("The application no longer has a baseline for this dependency");
  }

  const updated = await prisma.clientDependencyVersion.update({
    where: { id: rowId },
    data: {
      installedVersion: baseline.baselineVersion,
      source: "Inherited",
      overrideReason: null,
      comparisonStatus: "Equal",
      updatedBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Update",
    recordType: "ClientDependencyVersion",
    recordId: rowId,
    newValue: { reset: true, installedVersion: baseline.baselineVersion },
  });

  return updated;
}
