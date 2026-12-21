import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as products from "./products.service.js";

export const productsRouter = Router();
productsRouter.use(requireAuth);

const businessCriticality = z.enum(["Critical", "High", "Medium", "Low"]);
const dataClassification = z.enum(["Public", "Internal", "Confidential", "Restricted"]);
const applicationType = z.enum(["Web", "Mobile", "Desktop", "Api", "Batch", "DatabaseComponent", "Other"]);

// FR-PRD-001
const createProductSchema = z.object({
  name: z.string().min(1).max(150),
  code: z.string().min(1),
  ownerUserId: z.string().min(1),
  businessCriticality,
  description: z.string().max(4000).optional(),
  productType: z.string().max(30).optional(),
  technicalLeadId: z.string().optional(),
  dataClassification: dataClassification.optional(),
  handlesFinancialData: z.boolean().optional(),
});

const productStatus = z.enum(["Active", "Maintenance", "EndOfLife", "Retired"]);

productsRouter.get("/products", async (req, res, next) => {
  try {
    const query = z
      .object({ search: z.string().optional(), status: productStatus.optional() })
      .parse(req.query);
    const list = await products.listProducts(query);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

productsRouter.post("/products", async (req, res, next) => {
  try {
    const input = createProductSchema.parse(req.body);
    const product = await products.createProduct(input, actorFromRequest(req));
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

productsRouter.get("/applications", async (_req, res, next) => {
  try {
    const list = await products.listApplications();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

productsRouter.get("/products/:id", async (req, res, next) => {
  try {
    const product = await products.getProduct(parseId(req.params.id));
    res.json(product);
  } catch (err) {
    next(err);
  }
});

productsRouter.post("/products/:id/archive", async (req, res, next) => {
  try {
    const product = await products.archiveProduct(parseId(req.params.id), actorFromRequest(req));
    res.json(product);
  } catch (err) {
    next(err);
  }
});

// FR-PRD-002
const createApplicationSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(150),
  applicationType,
  isInternetFacing: z.boolean().optional(),
  handlesSensitiveData: z.boolean().optional(),
  technicalLeadId: z.string().optional(),
  repositoryReference: z.string().max(255).optional(),
});

productsRouter.post("/products/:id/applications", async (req, res, next) => {
  try {
    const input = createApplicationSchema.parse(req.body);
    const application = await products.createApplication(
      { ...input, productId: req.params.id },
      actorFromRequest(req),
    );
    res.status(201).json(application);
  } catch (err) {
    next(err);
  }
});

const createModuleSchema = z.object({
  name: z.string().min(1).max(150),
  description: z.string().max(1000).optional(),
  criticality: businessCriticality.optional(),
  ownerUserId: z.string().optional(),
});

productsRouter.post("/applications/:id/modules", async (req, res, next) => {
  try {
    const input = createModuleSchema.parse(req.body);
    const moduleRow = await products.createModule(
      { ...input, applicationId: req.params.id },
      actorFromRequest(req),
    );
    res.status(201).json(moduleRow);
  } catch (err) {
    next(err);
  }
});

// FR-PRD-003
const createVersionSchema = z.object({
  applicationId: z.string().optional(),
  versionLabel: z.string().min(1).max(40),
  releaseDate: z.string().optional(),
  isCurrentStable: z.boolean().optional(),
  releaseNotesReference: z.string().max(255).optional(),
});

productsRouter.post("/products/:id/versions", async (req, res, next) => {
  try {
    const input = createVersionSchema.parse(req.body);
    const version = await products.createProductVersion(
      { ...input, productId: req.params.id },
      actorFromRequest(req),
    );
    res.status(201).json(version);
  } catch (err) {
    next(err);
  }
});
