import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { assertApplicationAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";
import type { SupportStatus, TechnologyRole } from "@prisma/client";

const MODULE_CODE = "FR-TEC";

// TECH_CATEGORY lookup (Section 26.4): admin-managed, not a Prisma enum.
export function listTechnologyCategories() {
  return prisma.technologyCategory.findMany({
    where: { isArchived: false },
    orderBy: { name: "asc" },
  });
}

export async function createTechnologyCategory(input: { name: string }, actor: Actor) {
  const category = await prisma.technologyCategory.create({
    data: { name: input.name.trim(), createdBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "TechnologyCategory",
    recordId: category.id,
    newValue: { name: category.name },
  });

  return category;
}

// FR-TEC-001: the catalog is data, changeable without code changes (BR-009).
export interface CreateTechnologyInput {
  name: string;
  category: string;
  vendor?: string;
  description?: string;
}

export async function createTechnology(input: CreateTechnologyInput, actor: Actor) {
  const category = await prisma.technologyCategory.findFirst({
    where: { name: input.category.trim(), isArchived: false },
  });
  if (!category) {
    throw Errors.invalidValue("Category must be one of the configured technology categories");
  }

  const technology = await prisma.technology.create({
    data: {
      name: input.name.trim(),
      category: input.category.trim(),
      vendor: input.vendor,
      description: input.description,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "Technology",
    recordId: technology.id,
    newValue: { name: technology.name, category: technology.category },
  });

  return technology;
}

export function listTechnologies(category?: string) {
  return prisma.technology.findMany({
    where: { isArchived: false, category: category || undefined },
    include: { versions: { where: { isArchived: false }, orderBy: { versionLabel: "asc" } } },
    orderBy: { name: "asc" },
  });
}

// FR-TEC-002: version metadata (support status, end-of-support date, etc).
export interface CreateTechnologyVersionInput {
  technologyId: string;
  versionLabel: string;
  supportStatus?: SupportStatus;
  releaseDate?: string;
  endOfSupportDate?: string;
  isRecommended?: boolean;
  notes?: string;
}

export async function createTechnologyVersion(input: CreateTechnologyVersionInput, actor: Actor) {
  const version = await prisma.technologyVersion.create({
    data: {
      technologyId: BigInt(input.technologyId),
      versionLabel: input.versionLabel.trim(),
      supportStatus: input.supportStatus,
      releaseDate: input.releaseDate ? new Date(input.releaseDate) : undefined,
      endOfSupportDate: input.endOfSupportDate ? new Date(input.endOfSupportDate) : undefined,
      isRecommended: input.isRecommended,
      notes: input.notes,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "TechnologyVersion",
    recordId: version.id,
    newValue: { versionLabel: version.versionLabel },
  });

  return version;
}

// FR-TEC-003: the product baseline stack, attached to an application. A null
// productVersionId is the application-wide baseline (every version inherits
// it); set it to scope the entry to one specific ProductVersion instead, so
// the stack can differ release to release (e.g. v5.3.0 moved to Java 17).
export interface AttachApplicationTechnologyInput {
  applicationId: string;
  technologyVersionId: string;
  productVersionId?: string;
  role?: TechnologyRole;
}

export async function attachApplicationTechnology(input: AttachApplicationTechnologyInput, actor: Actor) {
  const applicationId = BigInt(input.applicationId);
  await assertApplicationAccess(applicationId, actor);
  const technologyVersionId = BigInt(input.technologyVersionId);
  const productVersionId = input.productVersionId ? BigInt(input.productVersionId) : null;

  const existing = await prisma.applicationTechnology.findFirst({
    where: { applicationId, technologyVersionId, productVersionId, isArchived: false },
  });
  if (existing) {
    throw Errors.duplicate("This technology version for this application (and version scope)");
  }

  // A version-agnostic baseline row (productVersionId null) for this exact
  // technology version already covers every version, including whichever
  // one a scoped row would single out — and the other way round, a scoped
  // row already covering a given deployed version would collide with a
  // baseline row for the same technologyVersionId there too. Either
  // combination makes installation-creation's clone step (clients.service.ts)
  // try to insert two InstallationTechnology rows for the same technology
  // version, which its own unique constraint rejects — so it's refused here
  // instead, before it can ever reach that point.
  const conflicting = await prisma.applicationTechnology.findFirst({
    where: {
      applicationId,
      technologyVersionId,
      isArchived: false,
      productVersionId: productVersionId === null ? { not: null } : null,
    },
  });
  if (conflicting) {
    throw Errors.invalidValue(
      productVersionId === null
        ? "This technology version already has a version-specific entry for this application — remove it first, or pick a different technology version"
        : "This technology version is already this application's version-wide baseline — remove it first if you want to scope it to one version",
    );
  }

  const row = await prisma.applicationTechnology.create({
    data: {
      applicationId,
      technologyVersionId,
      productVersionId: productVersionId ?? undefined,
      role: input.role,
      isBaseline: true,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "ApplicationTechnology",
    recordId: row.id,
  });

  return row;
}

export async function archiveApplicationTechnology(id: bigint, actor: Actor) {
  const row = await prisma.applicationTechnology.findUnique({ where: { id } });
  if (!row || row.isArchived) throw Errors.notFound();
  await assertApplicationAccess(row.applicationId, actor);

  const archived = await prisma.applicationTechnology.update({
    where: { id },
    data: { isArchived: true, updatedBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Archive",
    recordType: "ApplicationTechnology",
    recordId: id,
  });

  return archived;
}
