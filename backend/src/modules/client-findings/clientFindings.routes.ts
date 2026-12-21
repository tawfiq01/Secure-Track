import { Router } from "express";
import { z } from "zod";
import { ClientFindingStatus, Severity } from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as clientFindings from "./clientFindings.service.js";

export const clientFindingsRouter = Router();
clientFindingsRouter.use(requireAuth);

const severity = z.nativeEnum(Severity);
const clientFindingStatus = z.nativeEnum(ClientFindingStatus);

// FR-CRV-002
const registerFindingSchema = z.object({
  clientId: z.string().min(1),
  clientReference: z.string().min(1).max(80),
  clientSeverity: severity,
  reportedOn: z.string().min(1),
  clientDeadline: z.string().optional(),
  instanceId: z.string().optional(),
  securityTestId: z.string().optional(),
  vulnerabilityId: z.string().optional(),
  productId: z.string().optional(),
  title: z.string().max(250).optional(),
  description: z.string().optional(),
  category: z.string().max(40).optional(),
  cveId: z.string().max(20).optional(),
  cweId: z.string().max(12).optional(),
  cvssScore: z.number().min(0).max(10).optional(),
  internalSeverityOverride: severity.optional(),
  internalSeverityOverrideReason: z.string().max(500).optional(),
  duplicateOverrideReason: z.string().max(500).optional(),
});

clientFindingsRouter.get("/client-findings", async (req, res, next) => {
  try {
    const query = z
      .object({
        clientId: z.string().optional(),
        status: clientFindingStatus.optional(),
        search: z.string().optional(),
      })
      .parse(req.query);
    const list = await clientFindings.listClientFindings(query);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

clientFindingsRouter.post("/client-findings", async (req, res, next) => {
  try {
    const input = registerFindingSchema.parse(req.body);
    const finding = await clientFindings.registerClientFinding(input, actorFromRequest(req));
    res.status(201).json(finding);
  } catch (err) {
    next(err);
  }
});

// FR-CRV-001
const registerBulkSchema = z.object({
  clientId: z.string().min(1),
  reportedOn: z.string().min(1),
  findings: z.array(registerFindingSchema.omit({ clientId: true, reportedOn: true })).min(1),
});

clientFindingsRouter.post("/client-findings/bulk", async (req, res, next) => {
  try {
    const input = registerBulkSchema.parse(req.body);
    const results = await clientFindings.registerClientFindingsBulk(input, actorFromRequest(req));
    res.status(201).json({ items: results, total: results.length });
  } catch (err) {
    next(err);
  }
});

clientFindingsRouter.get("/client-findings/:id", async (req, res, next) => {
  try {
    const finding = await clientFindings.getClientFinding(parseId(req.params.id));
    res.json(finding);
  } catch (err) {
    next(err);
  }
});

const disputeSchema = z.object({ reason: z.string().min(1).max(2000) });

// FR-CRV-003
clientFindingsRouter.put("/client-findings/:id/dispute", async (req, res, next) => {
  try {
    const input = disputeSchema.parse(req.body);
    const finding = await clientFindings.disputeClientFinding(parseId(req.params.id), input.reason, actorFromRequest(req));
    res.json(finding);
  } catch (err) {
    next(err);
  }
});

const updateStatusSchema = z.object({ status: clientFindingStatus, reason: z.string().max(2000).optional() });

// FR-CRV-005
clientFindingsRouter.put("/client-findings/:id/status", async (req, res, next) => {
  try {
    const input = updateStatusSchema.parse(req.body);
    const finding = await clientFindings.updateStatus(parseId(req.params.id), input, actorFromRequest(req));
    res.json(finding);
  } catch (err) {
    next(err);
  }
});

const closeSchema = z.object({
  closureEvidenceReference: z.string().min(1).max(255),
  clientConfirmedOn: z.string().optional(),
});

// FR-CRV-007
clientFindingsRouter.put("/client-findings/:id/close", async (req, res, next) => {
  try {
    const input = closeSchema.parse(req.body);
    const finding = await clientFindings.closeClientFinding(parseId(req.params.id), input, actorFromRequest(req));
    res.json(finding);
  } catch (err) {
    next(err);
  }
});
