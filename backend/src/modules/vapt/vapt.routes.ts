import { Router } from "express";
import { z } from "zod";
import { Severity, TestStatus, TestType } from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as vapt from "./vapt.service.js";

export const vaptRouter = Router();
vaptRouter.use(requireAuth);

const testType = z.nativeEnum(TestType);
const testStatus = z.nativeEnum(TestStatus);
const severity = z.nativeEnum(Severity);

// FR-VAPT-001
const registerTestSchema = z.object({
  title: z.string().min(1).max(200),
  testType,
  applicationId: z.string().min(1),
  productVersionId: z.string().min(1),
  environmentId: z.string().min(1),
  clientId: z.string().optional(),
  testerName: z.string().min(1).max(120),
  testerOrganization: z.string().max(120).optional(),
  startDate: z.string().min(1),
  scopeDescription: z.string().min(1),
});

vaptRouter.get("/security-tests", async (req, res, next) => {
  try {
    const query = z
      .object({
        applicationId: z.string().optional(),
        clientId: z.string().optional(),
        status: testStatus.optional(),
        testType: testType.optional(),
      })
      .parse(req.query);
    const list = await vapt.listTests(query);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

// BR-023
vaptRouter.get("/security-tests/never-tested", async (_req, res, next) => {
  try {
    const list = await vapt.listNeverTested();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

// BR-021/BR-024
vaptRouter.get("/security-tests/coverage-gaps", async (_req, res, next) => {
  try {
    const list = await vapt.listCoverageGaps();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

vaptRouter.post("/security-tests", async (req, res, next) => {
  try {
    const input = registerTestSchema.parse(req.body);
    const test = await vapt.registerTest(input, actorFromRequest(req));
    res.status(201).json(test);
  } catch (err) {
    next(err);
  }
});

vaptRouter.get("/security-tests/:id", async (req, res, next) => {
  try {
    const test = await vapt.getTest(parseId(req.params.id));
    res.json(test);
  } catch (err) {
    next(err);
  }
});

const updateStatusSchema = z.object({
  status: testStatus,
  endDate: z.string().optional(),
  reportReference: z.string().max(255).optional(),
});

// FR-VAPT-002
vaptRouter.put("/security-tests/:id/status", async (req, res, next) => {
  try {
    const input = updateStatusSchema.parse(req.body);
    const test = await vapt.updateTestStatus(parseId(req.params.id), input, actorFromRequest(req));
    res.json(test);
  } catch (err) {
    next(err);
  }
});

const requestRetestSchema = z.object({
  testerName: z.string().min(1).max(120),
  testerOrganization: z.string().max(120).optional(),
  startDate: z.string().min(1),
  scopeDescription: z.string().optional(),
});

// FR-VAPT-008
vaptRouter.post("/security-tests/:id/retest", async (req, res, next) => {
  try {
    const input = requestRetestSchema.parse(req.body);
    const retest = await vapt.requestRetest(parseId(req.params.id), input, actorFromRequest(req));
    res.status(201).json(retest);
  } catch (err) {
    next(err);
  }
});

const addFindingSchema = z.object({
  findingReference: z.string().max(40).optional(),
  title: z.string().min(1).max(250),
  severity,
  cvssScore: z.number().min(0).max(10).optional(),
  location: z.string().max(255).optional(),
  description: z.string().optional(),
});

// FR-VAPT-006
vaptRouter.post("/security-tests/:id/findings", async (req, res, next) => {
  try {
    const input = addFindingSchema.parse(req.body);
    const finding = await vapt.addFinding(parseId(req.params.id), input, actorFromRequest(req));
    res.status(201).json(finding);
  } catch (err) {
    next(err);
  }
});

const linkFindingSchema = z.object({ vulnerabilityId: z.string().min(1) });

// FR-VAPT-006
vaptRouter.put("/security-findings/:id/link", async (req, res, next) => {
  try {
    const input = linkFindingSchema.parse(req.body);
    const finding = await vapt.linkFindingToVulnerability(
      parseId(req.params.id),
      parseId(input.vulnerabilityId),
      actorFromRequest(req),
    );
    res.json(finding);
  } catch (err) {
    next(err);
  }
});

const createVulnerabilityFromFindingSchema = z.object({
  title: z.string().max(250).optional(),
  description: z.string().min(1),
  category: z.string().min(1).max(40),
  cveId: z.string().max(20).optional(),
  cweId: z.string().max(12).optional(),
  cvssScore: z.number().min(0).max(10).optional(),
  cvssVector: z.string().max(120).optional(),
  exploitKnown: z.boolean().optional(),
  impactDescription: z.string().optional(),
  remediationGuidance: z.string().optional(),
  duplicateOverrideReason: z.string().max(500).optional(),
});

// FR-VAPT-006 (create-then-link)
vaptRouter.post("/security-findings/:id/vulnerability", async (req, res, next) => {
  try {
    const input = createVulnerabilityFromFindingSchema.parse(req.body);
    const finding = await vapt.createVulnerabilityFromFinding(parseId(req.params.id), input, actorFromRequest(req));
    res.status(201).json(finding);
  } catch (err) {
    next(err);
  }
});
