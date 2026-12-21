import { Router } from "express";
import { z } from "zod";
import {
  BusinessCriticality,
  DataClassification,
  DataExchangeDirection,
  EncryptionStatus,
  IntegrationRiskLevel,
  IntegrationType,
  SecurityAssessmentStatus,
  VendorSupportStatus,
} from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as integrations from "./integrations.service.js";

export const integrationsRouter = Router();
integrationsRouter.use(requireAuth);

const integrationType = z.nativeEnum(IntegrationType);
const encryptionStatus = z.nativeEnum(EncryptionStatus);
const vendorSupportStatus = z.nativeEnum(VendorSupportStatus);
const securityAssessmentStatus = z.nativeEnum(SecurityAssessmentStatus);
const dataExchangeDirection = z.nativeEnum(DataExchangeDirection);
const dataClassification = z.nativeEnum(DataClassification);
const businessCriticality = z.nativeEnum(BusinessCriticality);
const riskLevel = z.nativeEnum(IntegrationRiskLevel);

const registerIntegrationSchema = z.object({
  integrationName: z.string().min(1).max(150),
  providerName: z.string().min(1).max(150),
  integrationType,
  productId: z.string().min(1),
  applicationId: z.string().optional(),
  apiServiceVersion: z.string().max(40).optional(),
  authenticationMethod: z.string().max(60).optional(),
  dataClassification: dataClassification.optional(),
  dataExchangeDirection: dataExchangeDirection.optional(),
  sensitiveDataInvolved: z.boolean().optional(),
  encryptionStatus: encryptionStatus.optional(),
  certificateExpiryDate: z.string().optional(),
  vendorSupportStatus: vendorSupportStatus.optional(),
  securityAssessmentStatus: securityAssessmentStatus.optional(),
  lastSecurityReviewDate: z.string().optional(),
  knownVulnerabilities: z.string().optional(),
  businessOwnerId: z.string().optional(),
  technicalOwnerId: z.string().optional(),
  dependencyCriticality: businessCriticality.optional(),
  alternativeProvider: z.string().max(150).optional(),
  credentialReference: z.string().max(255).optional(),
  remarks: z.string().optional(),
  clientIds: z.array(z.string()).optional(),
});

integrationsRouter.get("/integrations", async (req, res, next) => {
  try {
    const query = z
      .object({
        productId: z.string().optional(),
        clientId: z.string().optional(),
        integrationType: integrationType.optional(),
        riskLevel: riskLevel.optional(),
      })
      .parse(req.query);
    const list = await integrations.listIntegrations(query);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.get("/integrations/certificates-expiring", async (req, res, next) => {
  try {
    const query = z.object({ withinDays: z.coerce.number().min(1).max(365).optional() }).parse(req.query);
    const list = await integrations.listExpiringCertificates(query.withinDays);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.post("/integrations", async (req, res, next) => {
  try {
    const input = registerIntegrationSchema.parse(req.body);
    const integration = await integrations.registerIntegration(input, actorFromRequest(req));
    res.status(201).json(integration);
  } catch (err) {
    next(err);
  }
});

integrationsRouter.get("/integrations/:id", async (req, res, next) => {
  try {
    const integration = await integrations.getIntegration(parseId(req.params.id));
    res.json(integration);
  } catch (err) {
    next(err);
  }
});

const updateIntegrationSchema = z.object({
  apiServiceVersion: z.string().max(40).optional(),
  authenticationMethod: z.string().max(60).optional(),
  encryptionStatus: encryptionStatus.optional(),
  certificateExpiryDate: z.string().nullable().optional(),
  vendorSupportStatus: vendorSupportStatus.optional(),
  securityAssessmentStatus: securityAssessmentStatus.optional(),
  lastSecurityReviewDate: z.string().nullable().optional(),
  knownVulnerabilities: z.string().optional(),
  dependencyCriticality: businessCriticality.optional(),
  alternativeProvider: z.string().max(150).optional(),
  credentialReference: z.string().max(255).optional(),
  remarks: z.string().optional(),
  businessOwnerId: z.string().optional(),
  technicalOwnerId: z.string().optional(),
});

integrationsRouter.put("/integrations/:id", async (req, res, next) => {
  try {
    const input = updateIntegrationSchema.parse(req.body);
    const integration = await integrations.updateIntegration(parseId(req.params.id), input, actorFromRequest(req));
    res.json(integration);
  } catch (err) {
    next(err);
  }
});

const linkClientSchema = z.object({ clientId: z.string().min(1) });

integrationsRouter.post("/integrations/:id/clients", async (req, res, next) => {
  try {
    const input = linkClientSchema.parse(req.body);
    const link = await integrations.linkClient(parseId(req.params.id), parseId(input.clientId), actorFromRequest(req));
    res.status(201).json(link);
  } catch (err) {
    next(err);
  }
});

integrationsRouter.delete("/integrations/:id/clients/:clientId", async (req, res, next) => {
  try {
    const link = await integrations.unlinkClient(parseId(req.params.id), parseId(req.params.clientId), actorFromRequest(req));
    res.json(link);
  } catch (err) {
    next(err);
  }
});
