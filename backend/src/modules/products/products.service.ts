import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { normalizeCode } from "../../lib/codes.js";
import { Errors } from "../../lib/errors.js";
import { assertApplicationAccess, assertOwnerOrAdmin, assertProductAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";
import type {
  ApplicationType,
  BusinessCriticality,
  DataClassification,
  ProductStatus,
} from "@prisma/client";

const MODULE_CODE = "FR-PRD";

export interface CreateProductInput {
  name: string;
  code: string;
  ownerUserId: string;
  businessCriticality: BusinessCriticality;
  description?: string;
  productType?: string;
  technicalLeadId?: string;
  dataClassification?: DataClassification;
  handlesFinancialData?: boolean;
}

// FR-PRD-001: Quick Add with only the 4 mandatory fields (name, code, owner,
// criticality); everything else optional (BR-045).
export async function createProduct(input: CreateProductInput, actor: Actor) {
  const code = normalizeCode(input.code);

  const product = await prisma.product.create({
    data: {
      code,
      name: input.name.trim(),
      description: input.description,
      productType: input.productType,
      ownerUserId: BigInt(input.ownerUserId),
      technicalLeadId: input.technicalLeadId ? BigInt(input.technicalLeadId) : undefined,
      businessCriticality: input.businessCriticality,
      dataClassification: input.dataClassification,
      handlesFinancialData: input.handlesFinancialData,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "Product",
    recordId: product.id,
    newValue: { code: product.code, name: product.name },
  });

  return product;
}

export interface ListProductsFilter {
  search?: string;
  status?: ProductStatus;
}

export function listProducts(filter: ListProductsFilter) {
  return prisma.product.findMany({
    where: {
      isArchived: false,
      status: filter.status,
      OR: filter.search
        ? [
            { name: { contains: filter.search, mode: "insensitive" } },
            { code: { contains: filter.search, mode: "insensitive" } },
          ]
        : undefined,
    },
    orderBy: { name: "asc" },
  });
}

// Flat application list (Section 33.2's /applications collection) — used by
// the client-installation picker so a user chooses "LoanFlow Web" rather than
// typing a raw application id.
export function listApplications() {
  return prisma.application.findMany({
    where: { isArchived: false },
    include: { product: { select: { id: true, name: true, code: true } } },
    orderBy: [{ product: { name: "asc" } }, { name: "asc" }],
  });
}

export async function getProduct(id: bigint) {
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, displayName: true } },
      applications: {
        where: { isArchived: false },
        include: {
          modules: { where: { isArchived: false } },
          applicationTechnologies: {
            where: { isArchived: false },
            include: { technologyVersion: { include: { technology: true } }, productVersion: true },
          },
        },
      },
      productVersions: { where: { isArchived: false }, orderBy: { releaseDate: "desc" } },
    },
  });
  if (!product || product.isArchived) throw Errors.notFound();
  return product;
}

// FR-PRD-008 / ST-2204: archiving is blocked while active client installations
// exist. (The SRS's confirmation dialog that *lists* those installations and
// archives through them is a client-relationship flow of its own — this is
// the guard-rail that makes that flow safe, not that flow itself.)
export async function archiveProduct(id: bigint, actor: Actor) {
  const current = await prisma.product.findUnique({ where: { id }, select: { ownerUserId: true } });
  if (!current) throw Errors.notFound();
  await assertOwnerOrAdmin(current.ownerUserId, actor);

  const activeInstallations = await prisma.clientInstallation.count({
    where: { productId: id, isArchived: false, status: { not: "Decommissioned" } },
  });
  if (activeInstallations > 0) {
    throw Errors.archiveBlocked(`${activeInstallations} client installation(s) are still active`);
  }

  const product = await prisma.product.update({
    where: { id },
    data: { isArchived: true, updatedBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Archive",
    recordType: "Product",
    recordId: id,
  });

  return product;
}

export interface CreateApplicationInput {
  productId: string;
  code: string;
  name: string;
  applicationType: ApplicationType;
  isInternetFacing?: boolean;
  handlesSensitiveData?: boolean;
  technicalLeadId?: string;
  repositoryReference?: string;
}

// FR-PRD-002: application name/code unique within the product.
export async function createApplication(input: CreateApplicationInput, actor: Actor) {
  await assertProductAccess(BigInt(input.productId), actor);
  const code = input.code.trim().toUpperCase();

  const application = await prisma.application.create({
    data: {
      productId: BigInt(input.productId),
      code,
      name: input.name.trim(),
      applicationType: input.applicationType,
      isInternetFacing: input.isInternetFacing,
      handlesSensitiveData: input.handlesSensitiveData,
      technicalLeadId: input.technicalLeadId ? BigInt(input.technicalLeadId) : undefined,
      repositoryReference: input.repositoryReference,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "Application",
    recordId: application.id,
    newValue: { code: application.code, name: application.name },
  });

  return application;
}

export interface CreateModuleInput {
  applicationId: string;
  name: string;
  description?: string;
  criticality?: BusinessCriticality;
  ownerUserId?: string;
}

export async function createModule(input: CreateModuleInput, actor: Actor) {
  await assertApplicationAccess(BigInt(input.applicationId), actor);
  const moduleRow = await prisma.module.create({
    data: {
      applicationId: BigInt(input.applicationId),
      name: input.name.trim(),
      description: input.description,
      criticality: input.criticality,
      ownerUserId: input.ownerUserId ? BigInt(input.ownerUserId) : undefined,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "Module",
    recordId: moduleRow.id,
  });

  return moduleRow;
}

export interface CreateProductVersionInput {
  productId: string;
  applicationId?: string;
  versionLabel: string;
  releaseDate?: string;
  isCurrentStable?: boolean;
  releaseNotesReference?: string;
}

// FR-PRD-003 deviation (confirmed by the business): different clients can be
// in production on different versions of the same product/application at
// the same time (e.g. Bank A still on v1 while Bank B is already on v2), so
// `isCurrentStable` is NOT exclusive — any number of a product+application's
// versions can carry it at once. It marks "this version is a supported,
// current-production release", not "the one and only current version".
export async function createProductVersion(input: CreateProductVersionInput, actor: Actor) {
  const productId = BigInt(input.productId);
  await assertProductAccess(productId, actor);
  const applicationId = input.applicationId ? BigInt(input.applicationId) : null;

  return prisma.$transaction(async (tx) => {
    const version = await tx.productVersion.create({
      data: {
        productId,
        applicationId: applicationId ?? undefined,
        versionLabel: input.versionLabel.trim(),
        releaseDate: input.releaseDate ? new Date(input.releaseDate) : undefined,
        isCurrentStable: input.isCurrentStable,
        releaseNotesReference: input.releaseNotesReference,
        createdBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "ProductVersion",
        recordId: version.id,
        newValue: { versionLabel: version.versionLabel, isCurrentStable: version.isCurrentStable },
      },
      tx,
    );

    return version;
  });
}
