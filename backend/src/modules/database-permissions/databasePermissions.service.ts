import {
  ActionPriority,
  ActionTriggerRule,
  DatabaseAccountStatus,
  DatabaseAccountType,
  DatabaseComplianceStatus,
  DatabasePrivilegeType,
  PasswordPolicyStatus,
  type Prisma,
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { assertNoSecret } from "../../lib/secrets.js";
import { isObjectCreationPrivilege, resolveEffectivePrivileges, wouldCreateCycle } from "../../lib/databasePrivileges.js";
import { addDays } from "../../lib/sla.js";
import { assertDatabaseInstanceAccess, assertProductAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";
import * as actionsService from "../actions/actions.service.js";

const MODULE_CODE = "FR-DB";
const REVIEW_CYCLE_DAYS = 90; // BR-034

// DATABASE_TYPE lookup: admin-managed, not a Prisma enum (BR-009, mirrors
// technologies.service.ts's TechnologyCategory).
export function listDatabaseTypes() {
  return prisma.databaseTypeOption.findMany({
    where: { isArchived: false },
    orderBy: { name: "asc" },
  });
}

export async function createDatabaseType(input: { name: string }, actor: Actor) {
  const databaseType = await prisma.databaseTypeOption.create({
    data: { name: input.name.trim(), createdBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "DatabaseTypeOption",
    recordId: databaseType.id,
    newValue: { name: databaseType.name },
  });

  return databaseType;
}

// ---------------------------------------------------------------------------
// FR-DB-001: register a database instance.
// ---------------------------------------------------------------------------
export interface RegisterInstanceInput {
  clientId: string;
  productId: string;
  applicationId: string;
  environmentId: string;
  databaseType: string;
  databaseVersion?: string;
  instanceReference?: string;
  schemaName?: string;
}

export async function registerInstance(input: RegisterInstanceInput, actor: Actor) {
  const [client, product, application, environment, databaseType] = await Promise.all([
    prisma.client.findUnique({ where: { id: BigInt(input.clientId) } }),
    prisma.product.findUnique({ where: { id: BigInt(input.productId) } }),
    prisma.application.findUnique({ where: { id: BigInt(input.applicationId) } }),
    prisma.environment.findUnique({ where: { id: BigInt(input.environmentId) } }),
    prisma.databaseTypeOption.findFirst({ where: { name: input.databaseType.trim(), isArchived: false } }),
  ]);
  if (!client || client.isArchived) throw Errors.notFound();
  if (!product || product.isArchived) throw Errors.notFound();
  if (!application || application.isArchived) throw Errors.notFound();
  if (!environment || environment.isArchived) throw Errors.notFound();
  if (!databaseType) throw Errors.invalidValue("Database type must be one of the configured database types");
  await assertProductAccess(product.id, actor);

  const instanceReference = input.instanceReference?.trim() || null;
  if (instanceReference) {
    const duplicate = await prisma.databaseInstance.findUnique({ where: { instanceReference } });
    if (duplicate) throw Errors.duplicate("This instance reference");
  }

  return prisma.$transaction(async (tx) => {
    const instance = await tx.databaseInstance.create({
      data: {
        clientId: client.id,
        productId: product.id,
        applicationId: application.id,
        environmentId: environment.id,
        databaseType: input.databaseType.trim(),
        databaseVersion: input.databaseVersion?.trim() || undefined,
        instanceReference,
        schemaName: input.schemaName?.trim() || undefined,
        createdBy: actor.id,
      },
    });
    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "DatabaseInstance",
        recordId: instance.id,
        newValue: { instanceReference },
      },
      tx,
    );
    return instance;
  });
}

export function listInstances(filter: { clientId?: string; productId?: string }) {
  return prisma.databaseInstance.findMany({
    where: {
      isArchived: false,
      clientId: filter.clientId ? BigInt(filter.clientId) : undefined,
      productId: filter.productId ? BigInt(filter.productId) : undefined,
    },
    include: {
      client: { select: { id: true, name: true } },
      product: { select: { id: true, name: true } },
      application: { select: { id: true, name: true } },
      environment: { select: { id: true, name: true, isProduction: true } },
      _count: { select: { accounts: true, roles: true } },
    },
    orderBy: { instanceReference: "asc" },
  });
}

export async function getInstance(id: bigint) {
  const instance = await prisma.databaseInstance.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true } },
      product: { select: { id: true, name: true } },
      application: { select: { id: true, name: true } },
      environment: { select: { id: true, name: true, isProduction: true } },
      accounts: { where: { isArchived: false } },
      roles: { where: { isArchived: false } },
    },
  });
  if (!instance || instance.isArchived) throw Errors.notFound();
  return instance;
}

// ---------------------------------------------------------------------------
// FR-DB-002/BR-032: register an account (one account type, see
// lib/databasePrivileges.ts's DEFAULT_OBJECT_CREATION_POLICY).
// ---------------------------------------------------------------------------
export interface RegisterAccountInput {
  databaseUsername: string;
  accountType: DatabaseAccountType;
  ownerUserId?: string;
  purpose?: string;
  passwordPolicyStatus?: PasswordPolicyStatus;
}

export async function registerAccount(instanceId: bigint, input: RegisterAccountInput, actor: Actor) {
  assertNoSecret(input.purpose, "purpose");
  const instance = await prisma.databaseInstance.findUnique({ where: { id: instanceId } });
  if (!instance || instance.isArchived) throw Errors.notFound();
  await assertProductAccess(instance.productId, actor);

  const databaseUsername = input.databaseUsername.trim();
  const duplicate = await prisma.databaseAccount.findUnique({
    where: { instanceId_databaseUsername: { instanceId, databaseUsername } },
  });
  if (duplicate) throw Errors.duplicate("An account with this username on this instance");

  return prisma.$transaction(async (tx) => {
    const account = await tx.databaseAccount.create({
      data: {
        instanceId,
        databaseUsername,
        accountType: input.accountType,
        ownerUserId: input.ownerUserId ? BigInt(input.ownerUserId) : undefined,
        purpose: input.purpose?.trim() || undefined,
        passwordPolicyStatus: input.passwordPolicyStatus ?? PasswordPolicyStatus.Unknown,
        nextReviewDate: addDays(new Date(), REVIEW_CYCLE_DAYS),
        createdBy: actor.id,
      },
    });
    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "DatabaseAccount",
        recordId: account.id,
        newValue: { databaseUsername, accountType: account.accountType },
      },
      tx,
    );
    return account;
  });
}

export function listAccounts(filter: { instanceId?: string; accountType?: DatabaseAccountType; complianceStatus?: DatabaseComplianceStatus }) {
  return prisma.databaseAccount.findMany({
    where: {
      isArchived: false,
      instanceId: filter.instanceId ? BigInt(filter.instanceId) : undefined,
      accountType: filter.accountType,
      complianceStatus: filter.complianceStatus,
    },
    include: {
      instance: {
        include: {
          client: { select: { id: true, name: true } },
          product: { select: { id: true, name: true } },
          application: { select: { id: true, name: true } },
          environment: { select: { id: true, name: true, isProduction: true } },
        },
      },
      owner: { select: { id: true, username: true, displayName: true } },
    },
    orderBy: [{ complianceStatus: "desc" }, { databaseUsername: "asc" }],
  });
}

export async function getAccount(id: bigint) {
  const account = await prisma.databaseAccount.findUnique({
    where: { id },
    include: {
      instance: {
        include: {
          application: { select: { id: true, name: true } },
          environment: { select: { id: true, name: true, isProduction: true } },
        },
      },
      owner: { select: { id: true, username: true, displayName: true } },
      directPrivileges: { where: { isArchived: false } },
      roleGrants: { where: { isArchived: false }, include: { grantedRole: true } },
      reviews: { include: { reviewer: { select: { id: true, username: true, displayName: true } } }, orderBy: { reviewDate: "desc" } },
    },
  });
  if (!account || account.isArchived) throw Errors.notFound();

  const effective = await resolveEffectivePrivileges(id);
  return { ...account, effectivePrivileges: effective };
}

// ---------------------------------------------------------------------------
// FR-DB-003: roles and role grants (BR-030: no cycle in role-to-role grants).
// ---------------------------------------------------------------------------
export async function registerRole(instanceId: bigint, roleName: string, actor: Actor) {
  const instance = await prisma.databaseInstance.findUnique({ where: { id: instanceId } });
  if (!instance || instance.isArchived) throw Errors.notFound();
  await assertProductAccess(instance.productId, actor);

  const name = roleName.trim();
  const duplicate = await prisma.databaseRole.findUnique({ where: { instanceId_roleName: { instanceId, roleName: name } } });
  if (duplicate) throw Errors.duplicate("A role with this name on this instance");

  return prisma.$transaction(async (tx) => {
    const role = await tx.databaseRole.create({ data: { instanceId, roleName: name, createdBy: actor.id } });
    await writeAuditLog(
      { userId: actor.id, userName: actor.username, moduleCode: MODULE_CODE, action: "Create", recordType: "DatabaseRole", recordId: role.id, newValue: { roleName: name } },
      tx,
    );
    return role;
  });
}

export async function grantRoleToAccount(accountId: bigint, grantedRoleId: bigint, actor: Actor) {
  const account = await prisma.databaseAccount.findUnique({ where: { id: accountId } });
  if (!account || account.isArchived) throw Errors.notFound();
  await assertDatabaseInstanceAccess(account.instanceId, actor);
  const role = await prisma.databaseRole.findUnique({ where: { id: grantedRoleId } });
  if (!role || role.isArchived || role.instanceId !== account.instanceId) throw Errors.notFound();

  const existing = await prisma.databaseRoleGrant.findUnique({ where: { accountId_grantedRoleId: { accountId, grantedRoleId } } });
  if (existing && !existing.isArchived) throw Errors.duplicate("This role grant");

  const grant = existing
    ? await prisma.databaseRoleGrant.update({ where: { id: existing.id }, data: { isArchived: false } })
    : await prisma.databaseRoleGrant.create({ data: { accountId, grantedRoleId, createdBy: actor.id } });

  await evaluateCompliance(accountId, actor);
  return grant;
}

export async function grantRoleToRole(holderRoleId: bigint, grantedRoleId: bigint, actor: Actor) {
  const holder = await prisma.databaseRole.findUnique({ where: { id: holderRoleId } });
  if (!holder || holder.isArchived) throw Errors.notFound();
  await assertDatabaseInstanceAccess(holder.instanceId, actor);
  const granted = await prisma.databaseRole.findUnique({ where: { id: grantedRoleId } });
  if (!granted || granted.isArchived || granted.instanceId !== holder.instanceId) throw Errors.notFound();

  if (await wouldCreateCycle(holderRoleId, grantedRoleId)) throw Errors.roleGrantCycle();

  const existing = await prisma.databaseRoleGrant.findUnique({ where: { holderRoleId_grantedRoleId: { holderRoleId, grantedRoleId } } });
  if (existing && !existing.isArchived) throw Errors.duplicate("This role grant");

  const grant = existing
    ? await prisma.databaseRoleGrant.update({ where: { id: existing.id }, data: { isArchived: false } })
    : await prisma.databaseRoleGrant.create({ data: { holderRoleId, grantedRoleId, createdBy: actor.id } });

  await evaluateComplianceForInstance(holder.instanceId, actor);
  return grant;
}

export async function revokeRoleGrant(id: bigint, actor: Actor) {
  const grant = await prisma.databaseRoleGrant.findUnique({ where: { id } });
  if (!grant || grant.isArchived) throw Errors.notFound();
  if (grant.accountId) {
    const account = await prisma.databaseAccount.findUnique({ where: { id: grant.accountId } });
    if (account) await assertDatabaseInstanceAccess(account.instanceId, actor);
  } else if (grant.holderRoleId) {
    const holder = await prisma.databaseRole.findUnique({ where: { id: grant.holderRoleId } });
    if (holder) await assertDatabaseInstanceAccess(holder.instanceId, actor);
  }
  const updated = await prisma.databaseRoleGrant.update({ where: { id }, data: { isArchived: true } });

  if (grant.accountId) await evaluateCompliance(grant.accountId, actor);
  else if (grant.holderRoleId) {
    const role = await prisma.databaseRole.findUnique({ where: { id: grant.holderRoleId } });
    if (role) await evaluateComplianceForInstance(role.instanceId, actor);
  }
  return updated;
}

// ---------------------------------------------------------------------------
// FR-DB-004/BR-029: direct privilege add. A privilege on an Application
// Runtime account is blocked outright when it is an object-creation
// privilege (the common, direct case); an indirect grant via a role is
// caught instead by evaluateCompliance below (FR-DB-006/007), since
// blocking every role grant up front would require resolving the whole
// role closure at grant time.
// ---------------------------------------------------------------------------
export interface AddPrivilegeInput {
  accountId?: string;
  roleId?: string;
  privilegeType: DatabasePrivilegeType;
  objectType?: string;
  objectName?: string;
}

export async function addPrivilege(input: AddPrivilegeInput, actor: Actor) {
  if ((!input.accountId) === (!input.roleId)) {
    throw Errors.invalidValue("Give exactly one of accountId or roleId");
  }

  let account = null;
  let role = null;
  if (input.accountId) {
    account = await prisma.databaseAccount.findUnique({ where: { id: BigInt(input.accountId) } });
    if (!account || account.isArchived) throw Errors.notFound();
    await assertDatabaseInstanceAccess(account.instanceId, actor);
    if (account.accountType === DatabaseAccountType.ApplicationRuntime && isObjectCreationPrivilege(input.privilegeType)) {
      throw Errors.prohibitedPrivilegeBlocked();
    }
  } else {
    role = await prisma.databaseRole.findUnique({ where: { id: BigInt(input.roleId!) } });
    if (!role || role.isArchived) throw Errors.notFound();
    await assertDatabaseInstanceAccess(role.instanceId, actor);
  }

  const privilege = await prisma.$transaction(async (tx) => {
    const created = await tx.databasePrivilege.create({
      data: {
        accountId: account?.id,
        roleId: role?.id,
        privilegeType: input.privilegeType,
        objectType: input.objectType?.trim() || undefined,
        objectName: input.objectName?.trim() || undefined,
        createdBy: actor.id,
      },
    });
    await writeAuditLog(
      { userId: actor.id, userName: actor.username, moduleCode: MODULE_CODE, action: "Create", recordType: "DatabasePrivilege", recordId: created.id, newValue: { privilegeType: input.privilegeType, objectType: input.objectType } },
      tx,
    );
    return created;
  });

  if (account) await evaluateCompliance(account.id, actor);
  else if (role) await evaluateComplianceForInstance(role.instanceId, actor);

  return privilege;
}

export async function revokePrivilege(id: bigint, actor: Actor) {
  const privilege = await prisma.databasePrivilege.findUnique({ where: { id } });
  if (!privilege || privilege.isArchived) throw Errors.notFound();
  if (privilege.accountId) {
    const account = await prisma.databaseAccount.findUnique({ where: { id: privilege.accountId } });
    if (account) await assertDatabaseInstanceAccess(account.instanceId, actor);
  } else if (privilege.roleId) {
    const role = await prisma.databaseRole.findUnique({ where: { id: privilege.roleId } });
    if (role) await assertDatabaseInstanceAccess(role.instanceId, actor);
  }
  const updated = await prisma.databasePrivilege.update({ where: { id }, data: { isArchived: true } });

  if (privilege.accountId) await evaluateCompliance(privilege.accountId, actor);
  else if (privilege.roleId) {
    const role = await prisma.databaseRole.findUnique({ where: { id: privilege.roleId } });
    if (role) await evaluateComplianceForInstance(role.instanceId, actor);
  }
  return updated;
}

// ---------------------------------------------------------------------------
// FR-DB-006/007/BR-029/031: object-creation privileges on an Application
// Runtime account are a Critical compliance violation. One P1 action
// (AR-10) is raised per account+privilege-source (dedup key = the
// DatabasePrivilege row, see actions.service.ts's runAr10 for the sweep
// equivalent of this).
// ---------------------------------------------------------------------------
export async function evaluateCompliance(accountId: bigint, actor: Actor) {
  const account = await prisma.databaseAccount.findUnique({ where: { id: accountId }, include: { instance: true } });
  if (!account || account.isArchived) return;

  if (account.accountType !== DatabaseAccountType.ApplicationRuntime) {
    if (account.complianceStatus === DatabaseComplianceStatus.Violation) {
      await prisma.databaseAccount.update({ where: { id: accountId }, data: { complianceStatus: DatabaseComplianceStatus.NotEvaluated } });
    }
    return;
  }

  const effective = await resolveEffectivePrivileges(accountId);
  const violations = effective.filter((p) => isObjectCreationPrivilege(p.privilegeType));
  const newStatus = violations.length > 0 ? DatabaseComplianceStatus.Violation : DatabaseComplianceStatus.Compliant;

  if (account.complianceStatus !== newStatus) {
    await prisma.databaseAccount.update({ where: { id: accountId }, data: { complianceStatus: newStatus } });
  }

  if (violations.length === 0) {
    await actionsService.autoResolveAutomatic(ActionTriggerRule.Ar10, "DatabaseAccount", accountId);
    return;
  }

  const owner = account.ownerUserId ?? (await resolveProductOwnerForInstance(account.instance.productId));
  if (!owner) return;
  await actionsService.createAutomaticAction({
    triggerRule: ActionTriggerRule.Ar10,
    actionTitle: `Prohibited CREATE privilege on runtime account ${account.databaseUsername}`,
    relatedModule: MODULE_CODE,
    relatedRecordType: "DatabaseAccount",
    relatedRecordId: account.id,
    productId: account.instance.productId,
    clientId: account.instance.clientId,
    priority: ActionPriority.P1,
    responsiblePersonId: owner,
    description: violations.map((v) => `${v.privilegeType} ${v.objectType ?? ""} (via ${v.source})`).join("; "),
  });
}

async function resolveProductOwnerForInstance(productId: bigint): Promise<bigint | undefined> {
  const product = await prisma.product.findUnique({ where: { id: productId } });
  return product?.technicalLeadId ?? product?.ownerUserId ?? undefined;
}

// A role grant can change compliance for every runtime account in the
// instance (not just one), since the grant graph may reach several
// accounts — Phase 1 volumes make a full-instance sweep reasonable, the
// same honest live-computation precedent as Step 7's coverage gaps.
async function evaluateComplianceForInstance(instanceId: bigint, actor: Actor) {
  const accounts = await prisma.databaseAccount.findMany({
    where: { instanceId, isArchived: false, accountType: DatabaseAccountType.ApplicationRuntime },
  });
  for (const account of accounts) {
    await evaluateCompliance(account.id, actor);
  }
}

// ---------------------------------------------------------------------------
// FR-DB-010/BR-034: periodic review, append-only history.
// ---------------------------------------------------------------------------
export interface RecordReviewInput {
  reviewDate: string;
  findings?: string;
  nextReviewDate?: string;
}

export async function recordReview(accountId: bigint, input: RecordReviewInput, actor: Actor) {
  const account = await prisma.databaseAccount.findUnique({ where: { id: accountId } });
  if (!account || account.isArchived) throw Errors.notFound();
  await assertDatabaseInstanceAccess(account.instanceId, actor);

  const reviewDate = new Date(input.reviewDate);
  const nextReviewDate = input.nextReviewDate ? new Date(input.nextReviewDate) : addDays(reviewDate, REVIEW_CYCLE_DAYS);

  return prisma.$transaction(async (tx) => {
    const review = await tx.databasePermissionReview.create({
      data: {
        accountId,
        reviewerId: actor.id,
        reviewDate,
        findings: input.findings?.trim() || undefined,
        nextReviewDate,
        createdBy: actor.id,
      },
    });
    await tx.databaseAccount.update({
      where: { id: accountId },
      data: { lastReviewDate: reviewDate, nextReviewDate, updatedBy: actor.id },
    });
    await writeAuditLog(
      { userId: actor.id, userName: actor.username, moduleCode: MODULE_CODE, action: "Create", recordType: "DatabasePermissionReview", recordId: review.id, newValue: { accountId: accountId.toString(), reviewDate } },
      tx,
    );
    return review;
  });
}

// BR-034: accounts whose next review date has passed.
export function listOverdueReviews() {
  return prisma.databaseAccount.findMany({
    where: { isArchived: false, nextReviewDate: { lt: new Date() } },
    include: {
      instance: {
        include: {
          client: { select: { id: true, name: true } },
          product: { select: { id: true, name: true } },
          application: { select: { id: true, name: true } },
          environment: { select: { id: true, name: true, isProduction: true } },
        },
      },
      owner: { select: { id: true, username: true, displayName: true } },
    },
    orderBy: { nextReviewDate: "asc" },
  });
}
