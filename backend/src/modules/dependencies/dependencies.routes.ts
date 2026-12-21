import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import * as dependencies from "./dependencies.service.js";

export const dependenciesRouter = Router();
dependenciesRouter.use(requireAuth);

const ecosystem = z.enum(["Maven", "Npm", "NuGet", "PyPI", "Pub", "Other"]);
const scope = z.enum(["Runtime", "Build", "Test"]);

const createDependencySchema = z.object({
  ecosystem,
  name: z.string().min(1).max(200),
  licenseName: z.string().max(80).optional(),
  description: z.string().max(1000).optional(),
});

dependenciesRouter.get("/dependencies", async (req, res, next) => {
  try {
    const query = z.object({ ecosystem: ecosystem.optional() }).parse(req.query);
    const list = await dependencies.listDependencies(query.ecosystem);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

dependenciesRouter.post("/dependencies", async (req, res, next) => {
  try {
    const input = createDependencySchema.parse(req.body);
    const dependency = await dependencies.createDependency(input, actorFromRequest(req));
    res.status(201).json(dependency);
  } catch (err) {
    next(err);
  }
});

const attachSchema = z.object({
  dependencyId: z.string().min(1),
  baselineVersion: z.string().min(1).max(40),
  recommendedVersion: z.string().max(40).optional(),
  scope: scope.optional(),
  isDirect: z.boolean().optional(),
});

// FR-DEP-002
dependenciesRouter.post("/applications/:id/dependencies", async (req, res, next) => {
  try {
    const input = attachSchema.parse(req.body);
    const row = await dependencies.attachApplicationDependency(
      { ...input, applicationId: req.params.id },
      actorFromRequest(req),
    );
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});
