import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as technologies from "./technologies.service.js";

export const technologiesRouter = Router();
technologiesRouter.use(requireAuth);

const supportStatus = z.enum(["Supported", "Maintenance", "Deprecated", "EndOfSupport"]);
const technologyRole = z.enum(["Runtime", "Framework", "Database", "Server", "OperatingSystem", "Other"]);

const createTechnologyCategorySchema = z.object({
  name: z.string().min(1).max(40),
});

technologiesRouter.get("/technology-categories", async (_req, res, next) => {
  try {
    const list = await technologies.listTechnologyCategories();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

technologiesRouter.post("/technology-categories", async (req, res, next) => {
  try {
    const input = createTechnologyCategorySchema.parse(req.body);
    const category = await technologies.createTechnologyCategory(input, actorFromRequest(req));
    res.status(201).json(category);
  } catch (err) {
    next(err);
  }
});

const createTechnologySchema = z.object({
  name: z.string().min(1).max(120),
  category: z.string().min(1).max(40),
  vendor: z.string().max(120).optional(),
  description: z.string().max(1000).optional(),
});

technologiesRouter.get("/technologies", async (req, res, next) => {
  try {
    const { category } = req.query;
    const list = await technologies.listTechnologies(typeof category === "string" ? category : undefined);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

technologiesRouter.post("/technologies", async (req, res, next) => {
  try {
    const input = createTechnologySchema.parse(req.body);
    const technology = await technologies.createTechnology(input, actorFromRequest(req));
    res.status(201).json(technology);
  } catch (err) {
    next(err);
  }
});

const createVersionSchema = z.object({
  versionLabel: z.string().min(1).max(40),
  supportStatus: supportStatus.optional(),
  releaseDate: z.string().optional(),
  endOfSupportDate: z.string().optional(),
  isRecommended: z.boolean().optional(),
  notes: z.string().max(1000).optional(),
});

technologiesRouter.post("/technologies/:id/versions", async (req, res, next) => {
  try {
    const input = createVersionSchema.parse(req.body);
    const version = await technologies.createTechnologyVersion(
      { ...input, technologyId: req.params.id },
      actorFromRequest(req),
    );
    res.status(201).json(version);
  } catch (err) {
    next(err);
  }
});

const attachSchema = z.object({
  technologyVersionId: z.string().min(1),
  productVersionId: z.string().optional(),
  role: technologyRole.optional(),
});

// FR-TEC-003: attach a technology version to an application's baseline stack.
technologiesRouter.post("/applications/:id/technologies", async (req, res, next) => {
  try {
    const input = attachSchema.parse(req.body);
    const row = await technologies.attachApplicationTechnology(
      { ...input, applicationId: req.params.id },
      actorFromRequest(req),
    );
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

technologiesRouter.post("/application-technologies/:id/archive", async (req, res, next) => {
  try {
    const row = await technologies.archiveApplicationTechnology(parseId(req.params.id), actorFromRequest(req));
    res.json(row);
  } catch (err) {
    next(err);
  }
});
