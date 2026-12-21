import { Router } from "express";
import { z } from "zod";
import {
  ClosureStatus,
  ComponentType,
  ConfirmationStatus,
  DeploymentStatus,
  FixationStatus,
  InstanceStatus,
  Severity,
  VerificationStatus,
  VulnerabilityOrigin,
  VulnerabilitySourceType,
} from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as vulnerabilities from "./vulnerabilities.service.js";

export const vulnerabilitiesRouter = Router();
vulnerabilitiesRouter.use(requireAuth);

const severity = z.nativeEnum(Severity);
const fixationStatus = z.nativeEnum(FixationStatus);
const closureStatus = z.nativeEnum(ClosureStatus);

// FR-VUL-001
const createVulnerabilitySchema = z.object({
  title: z.string().min(1).max(250),
  description: z.string().min(1),
  category: z.string().min(1).max(40),
  origin: z.nativeEnum(VulnerabilityOrigin),
  productId: z.string().min(1),
  cveId: z
    .string()
    .max(20)
    .regex(/^CVE-\d{4}-\d{4,}$/i, "CVE id must match CVE-yyyy-nnnn (4 or more digits)")
    .optional(),
  cweId: z.string().max(12).optional(),
  cvssScore: z.number().min(0).max(10).optional(),
  cvssVector: z.string().max(120).optional(),
  severityOverride: severity.optional(),
  severityOverrideReason: z.string().max(500).optional(),
  exploitKnown: z.boolean().optional(),
  discoveredOn: z.string().min(1),
  ownerUserId: z.string().optional(),
  impactDescription: z.string().optional(),
  remediationGuidance: z.string().optional(),
  duplicateOverrideReason: z.string().max(500).optional(),
});

const createVulnerabilityCategorySchema = z.object({
  name: z.string().min(1).max(40),
});

vulnerabilitiesRouter.get("/vulnerability-categories", async (_req, res, next) => {
  try {
    const list = await vulnerabilities.listVulnerabilityCategories();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

vulnerabilitiesRouter.post("/vulnerability-categories", async (req, res, next) => {
  try {
    const input = createVulnerabilityCategorySchema.parse(req.body);
    const category = await vulnerabilities.createVulnerabilityCategory(input, actorFromRequest(req));
    res.status(201).json(category);
  } catch (err) {
    next(err);
  }
});

vulnerabilitiesRouter.get("/vulnerabilities", async (req, res, next) => {
  try {
    const query = z
      .object({
        productId: z.string().optional(),
        severity: severity.optional(),
        fixationStatus: fixationStatus.optional(),
        closureStatus: closureStatus.optional(),
        ownerUserId: z.string().optional(),
        search: z.string().optional(),
      })
      .parse(req.query);
    const list = await vulnerabilities.listVulnerabilities(query);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

vulnerabilitiesRouter.get("/vulnerabilities/overdue", async (_req, res, next) => {
  try {
    const list = await vulnerabilities.listOverdueInstances();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

vulnerabilitiesRouter.post("/vulnerabilities", async (req, res, next) => {
  try {
    const input = createVulnerabilitySchema.parse(req.body);
    const vulnerability = await vulnerabilities.createVulnerability(input, actorFromRequest(req));
    res.status(201).json(vulnerability);
  } catch (err) {
    next(err);
  }
});

vulnerabilitiesRouter.get("/vulnerabilities/:id", async (req, res, next) => {
  try {
    const vulnerability = await vulnerabilities.getVulnerability(parseId(req.params.id));
    res.json(vulnerability);
  } catch (err) {
    next(err);
  }
});

const updateSeveritySchema = z.object({
  cvssScore: z.number().min(0).max(10).optional(),
  cvssVector: z.string().max(120).optional(),
  severityOverride: severity.optional(),
  overrideReason: z.string().max(500).optional(),
});

// FR-VUL-003
vulnerabilitiesRouter.put("/vulnerabilities/:id/severity", async (req, res, next) => {
  try {
    const input = updateSeveritySchema.parse(req.body);
    const vulnerability = await vulnerabilities.updateSeverity(parseId(req.params.id), input, actorFromRequest(req));
    res.json(vulnerability);
  } catch (err) {
    next(err);
  }
});

const updateFixationStatusSchema = z.object({
  status: fixationStatus,
  reason: z.string().max(500).optional(),
  fixationDocumentLink: z.string().max(500).optional(),
});

// FR-VUL-008/009
vulnerabilitiesRouter.put("/vulnerabilities/:id/fixation-status", async (req, res, next) => {
  try {
    const input = updateFixationStatusSchema.parse(req.body);
    const vulnerability = await vulnerabilities.updateFixationStatus(parseId(req.params.id), input, actorFromRequest(req));
    res.json(vulnerability);
  } catch (err) {
    next(err);
  }
});

const addSourceSchema = z.object({
  sourceType: z.nativeEnum(VulnerabilitySourceType),
  sourceReference: z.string().min(1).max(120),
  clientId: z.string().optional(),
  reportedByName: z.string().max(120).optional(),
  reportedOn: z.string().min(1),
  notes: z.string().max(1000).optional(),
});

// FR-VUL-006
vulnerabilitiesRouter.post("/vulnerabilities/:id/sources", async (req, res, next) => {
  try {
    const input = addSourceSchema.parse(req.body);
    const source = await vulnerabilities.addSource(parseId(req.params.id), input, actorFromRequest(req));
    res.status(201).json(source);
  } catch (err) {
    next(err);
  }
});

const addComponentSchema = z.object({
  componentType: z.nativeEnum(ComponentType),
  applicationId: z.string().optional(),
  moduleId: z.string().optional(),
  dependencyId: z.string().optional(),
  technologyId: z.string().optional(),
  affectedFrom: z.string().max(40).optional(),
  affectedTo: z.string().max(40).optional(),
  affectedToInclusive: z.boolean().optional(),
  fixedVersion: z.string().max(40).optional(),
  rangeNote: z.string().max(300).optional(),
});

// FR-VUL-004
vulnerabilitiesRouter.post("/vulnerabilities/:id/components", async (req, res, next) => {
  try {
    const input = addComponentSchema.parse(req.body);
    const component = await vulnerabilities.addAffectedComponent(parseId(req.params.id), input, actorFromRequest(req));
    res.status(201).json(component);
  } catch (err) {
    next(err);
  }
});

// BR-042/ADR-07: soft-archive a wrongly-added affected component.
vulnerabilitiesRouter.post("/vulnerabilities/:id/components/:componentId/archive", async (req, res, next) => {
  try {
    const component = await vulnerabilities.archiveAffectedComponent(
      parseId(req.params.id),
      parseId(req.params.componentId),
      actorFromRequest(req),
    );
    res.json(component);
  } catch (err) {
    next(err);
  }
});

// FR-VUL-005
vulnerabilitiesRouter.post("/vulnerabilities/:id/identify-affected", async (req, res, next) => {
  try {
    const result = await vulnerabilities.identifyAffectedInstallations(parseId(req.params.id), actorFromRequest(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const createInstanceFromDependencySchema = z.object({
  clientDependencyVersionId: z.string().min(1),
});

// FR-VUL-010 (dependency-row source)
vulnerabilitiesRouter.post("/vulnerabilities/:id/instances/from-dependency", async (req, res, next) => {
  try {
    const input = createInstanceFromDependencySchema.parse(req.body);
    const instance = await vulnerabilities.createInstanceFromDependencyRow(
      parseId(req.params.id),
      parseId(input.clientDependencyVersionId),
      actorFromRequest(req),
    );
    res.status(201).json(instance);
  } catch (err) {
    next(err);
  }
});

const markNotApplicableSchema = z.object({
  status: z.enum([InstanceStatus.NotAffected, InstanceStatus.FalsePositive]),
  reason: z.string().min(1).max(500),
});

// FR-VUL-011
vulnerabilitiesRouter.put("/instances/:id/not-applicable", async (req, res, next) => {
  try {
    const input = markNotApplicableSchema.parse(req.body);
    const instance = await vulnerabilities.markInstanceNotApplicable(parseId(req.params.id), input, actorFromRequest(req));
    res.json(instance);
  } catch (err) {
    next(err);
  }
});

const updateDeploymentStatusSchema = z.object({
  status: z.nativeEnum(DeploymentStatus),
  scheduledDeploymentDate: z.string().optional(),
  notes: z.string().max(1000).optional(),
});

// FR-DPL
vulnerabilitiesRouter.put("/instances/:id/deployment-status", async (req, res, next) => {
  try {
    const input = updateDeploymentStatusSchema.parse(req.body);
    const instance = await vulnerabilities.updateDeploymentStatus(parseId(req.params.id), input, actorFromRequest(req));
    res.json(instance);
  } catch (err) {
    next(err);
  }
});

const updateVerificationStatusSchema = z.object({
  status: z.nativeEnum(VerificationStatus),
  evidenceReference: z.string().max(500).optional(),
});

// FR-VER
vulnerabilitiesRouter.put("/instances/:id/verification-status", async (req, res, next) => {
  try {
    const input = updateVerificationStatusSchema.parse(req.body);
    const instance = await vulnerabilities.updateVerificationStatus(parseId(req.params.id), input, actorFromRequest(req));
    res.json(instance);
  } catch (err) {
    next(err);
  }
});

const updateConfirmationStatusSchema = z.object({
  status: z.nativeEnum(ConfirmationStatus),
});

// FR-VUL-009
vulnerabilitiesRouter.put("/instances/:id/confirmation-status", async (req, res, next) => {
  try {
    const input = updateConfirmationStatusSchema.parse(req.body);
    const instance = await vulnerabilities.updateConfirmationStatus(parseId(req.params.id), input.status, actorFromRequest(req));
    res.json(instance);
  } catch (err) {
    next(err);
  }
});
