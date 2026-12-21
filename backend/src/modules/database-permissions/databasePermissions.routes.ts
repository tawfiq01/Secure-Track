import { Router } from "express";
import { z } from "zod";
import { DatabaseAccountType, DatabaseComplianceStatus, DatabasePrivilegeType, PasswordPolicyStatus } from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as dbPermissions from "./databasePermissions.service.js";

export const databasePermissionsRouter = Router();
databasePermissionsRouter.use(requireAuth);

const accountType = z.nativeEnum(DatabaseAccountType);
const complianceStatus = z.nativeEnum(DatabaseComplianceStatus);
const privilegeType = z.nativeEnum(DatabasePrivilegeType);
const passwordPolicyStatus = z.nativeEnum(PasswordPolicyStatus);

const createDatabaseTypeSchema = z.object({
  name: z.string().min(1).max(40),
});

databasePermissionsRouter.get("/database-types", async (_req, res, next) => {
  try {
    const list = await dbPermissions.listDatabaseTypes();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

databasePermissionsRouter.post("/database-types", async (req, res, next) => {
  try {
    const input = createDatabaseTypeSchema.parse(req.body);
    const databaseType = await dbPermissions.createDatabaseType(input, actorFromRequest(req));
    res.status(201).json(databaseType);
  } catch (err) {
    next(err);
  }
});

// FR-DB-001
const registerInstanceSchema = z.object({
  clientId: z.string().min(1),
  productId: z.string().min(1),
  applicationId: z.string().min(1),
  environmentId: z.string().min(1),
  databaseType: z.string().min(1).max(40),
  databaseVersion: z.string().max(40).optional(),
  instanceReference: z.string().max(120).optional(),
  schemaName: z.string().max(120).optional(),
});

databasePermissionsRouter.get("/database-instances", async (req, res, next) => {
  try {
    const query = z.object({ clientId: z.string().optional(), productId: z.string().optional() }).parse(req.query);
    const list = await dbPermissions.listInstances(query);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

databasePermissionsRouter.post("/database-instances", async (req, res, next) => {
  try {
    const input = registerInstanceSchema.parse(req.body);
    const instance = await dbPermissions.registerInstance(input, actorFromRequest(req));
    res.status(201).json(instance);
  } catch (err) {
    next(err);
  }
});

databasePermissionsRouter.get("/database-instances/:id", async (req, res, next) => {
  try {
    const instance = await dbPermissions.getInstance(parseId(req.params.id));
    res.json(instance);
  } catch (err) {
    next(err);
  }
});

// FR-DB-010/BR-034
databasePermissionsRouter.get("/database-accounts/overdue-reviews", async (_req, res, next) => {
  try {
    const list = await dbPermissions.listOverdueReviews();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

const registerAccountSchema = z.object({
  databaseUsername: z.string().min(1).max(120),
  accountType,
  ownerUserId: z.string().optional(),
  purpose: z.string().max(500).optional(),
  passwordPolicyStatus: passwordPolicyStatus.optional(),
});

databasePermissionsRouter.post("/database-instances/:id/accounts", async (req, res, next) => {
  try {
    const input = registerAccountSchema.parse(req.body);
    const account = await dbPermissions.registerAccount(parseId(req.params.id), input, actorFromRequest(req));
    res.status(201).json(account);
  } catch (err) {
    next(err);
  }
});

databasePermissionsRouter.get("/database-accounts", async (req, res, next) => {
  try {
    const query = z
      .object({ instanceId: z.string().optional(), accountType: accountType.optional(), complianceStatus: complianceStatus.optional() })
      .parse(req.query);
    const list = await dbPermissions.listAccounts(query);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

databasePermissionsRouter.get("/database-accounts/:id", async (req, res, next) => {
  try {
    const account = await dbPermissions.getAccount(parseId(req.params.id));
    res.json(account);
  } catch (err) {
    next(err);
  }
});

const registerRoleSchema = z.object({ roleName: z.string().min(1).max(120) });

databasePermissionsRouter.post("/database-instances/:id/roles", async (req, res, next) => {
  try {
    const input = registerRoleSchema.parse(req.body);
    const role = await dbPermissions.registerRole(parseId(req.params.id), input.roleName, actorFromRequest(req));
    res.status(201).json(role);
  } catch (err) {
    next(err);
  }
});

const grantRoleToAccountSchema = z.object({ roleId: z.string().min(1) });

databasePermissionsRouter.post("/database-accounts/:id/role-grants", async (req, res, next) => {
  try {
    const input = grantRoleToAccountSchema.parse(req.body);
    const grant = await dbPermissions.grantRoleToAccount(parseId(req.params.id), parseId(input.roleId), actorFromRequest(req));
    res.status(201).json(grant);
  } catch (err) {
    next(err);
  }
});

const grantRoleToRoleSchema = z.object({ grantedRoleId: z.string().min(1) });

databasePermissionsRouter.post("/database-roles/:id/role-grants", async (req, res, next) => {
  try {
    const input = grantRoleToRoleSchema.parse(req.body);
    const grant = await dbPermissions.grantRoleToRole(parseId(req.params.id), parseId(input.grantedRoleId), actorFromRequest(req));
    res.status(201).json(grant);
  } catch (err) {
    next(err);
  }
});

databasePermissionsRouter.delete("/database-role-grants/:id", async (req, res, next) => {
  try {
    const grant = await dbPermissions.revokeRoleGrant(parseId(req.params.id), actorFromRequest(req));
    res.json(grant);
  } catch (err) {
    next(err);
  }
});

const addPrivilegeSchema = z.object({
  accountId: z.string().optional(),
  roleId: z.string().optional(),
  privilegeType,
  objectType: z.string().max(40).optional(),
  objectName: z.string().max(200).optional(),
});

databasePermissionsRouter.post("/database-privileges", async (req, res, next) => {
  try {
    const input = addPrivilegeSchema.parse(req.body);
    const privilege = await dbPermissions.addPrivilege(input, actorFromRequest(req));
    res.status(201).json(privilege);
  } catch (err) {
    next(err);
  }
});

databasePermissionsRouter.delete("/database-privileges/:id", async (req, res, next) => {
  try {
    const privilege = await dbPermissions.revokePrivilege(parseId(req.params.id), actorFromRequest(req));
    res.json(privilege);
  } catch (err) {
    next(err);
  }
});

const recordReviewSchema = z.object({
  reviewDate: z.string().min(1),
  findings: z.string().optional(),
  nextReviewDate: z.string().optional(),
});

databasePermissionsRouter.post("/database-accounts/:id/reviews", async (req, res, next) => {
  try {
    const input = recordReviewSchema.parse(req.body);
    const review = await dbPermissions.recordReview(parseId(req.params.id), input, actorFromRequest(req));
    res.status(201).json(review);
  } catch (err) {
    next(err);
  }
});
