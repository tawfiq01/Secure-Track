import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { assertApplicationAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";
import type { DependencyEcosystem, DependencyScope } from "@prisma/client";

const MODULE_CODE = "FR-DEP";

// FR-DEP-001: one catalog entry per package identity, independent of version.
export interface CreateDependencyInput {
  ecosystem: DependencyEcosystem;
  name: string;
  licenseName?: string;
  description?: string;
}

export async function createDependency(input: CreateDependencyInput, actor: Actor) {
  const dependency = await prisma.dependency.create({
    data: {
      ecosystem: input.ecosystem,
      name: input.name.trim(),
      licenseName: input.licenseName,
      description: input.description,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "Dependency",
    recordId: dependency.id,
    newValue: { ecosystem: dependency.ecosystem, name: dependency.name },
  });

  return dependency;
}

export function listDependencies(ecosystem?: DependencyEcosystem) {
  return prisma.dependency.findMany({
    where: { isArchived: false, ecosystem },
    orderBy: { name: "asc" },
  });
}

// FR-DEP-002: application dependency baseline (direct/transitive, current and
// recommended versions).
export interface AttachApplicationDependencyInput {
  applicationId: string;
  dependencyId: string;
  baselineVersion: string;
  recommendedVersion?: string;
  scope?: DependencyScope;
  isDirect?: boolean;
}

export async function attachApplicationDependency(input: AttachApplicationDependencyInput, actor: Actor) {
  await assertApplicationAccess(BigInt(input.applicationId), actor);
  const row = await prisma.applicationDependency.create({
    data: {
      applicationId: BigInt(input.applicationId),
      dependencyId: BigInt(input.dependencyId),
      baselineVersion: input.baselineVersion.trim(),
      recommendedVersion: input.recommendedVersion,
      scope: input.scope,
      isDirect: input.isDirect,
      createdBy: actor.id,
    },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "ApplicationDependency",
    recordId: row.id,
    newValue: { baselineVersion: row.baselineVersion },
  });

  return row;
}
