import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as roles from "./roles.service.js";

export const rolesRouter = Router();
rolesRouter.use(requireAuth);

const createRoleSchema = z.object({
  code: z.string().min(2).max(50),
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
});

rolesRouter.get("/roles", async (_req, res, next) => {
  try {
    const list = await roles.listRoles();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

rolesRouter.post("/roles", async (req, res, next) => {
  try {
    const input = createRoleSchema.parse(req.body);
    const role = await roles.createRole(input, actorFromRequest(req));
    res.status(201).json(role);
  } catch (err) {
    next(err);
  }
});

rolesRouter.get("/roles/:id", async (req, res, next) => {
  try {
    const role = await roles.getRole(parseId(req.params.id));
    res.json(role);
  } catch (err) {
    next(err);
  }
});

const assignUserSchema = z.object({ userId: z.string().min(1) });

rolesRouter.post("/roles/:id/users", async (req, res, next) => {
  try {
    const { userId } = assignUserSchema.parse(req.body);
    const role = await roles.assignUserToRole(parseId(req.params.id), parseId(userId), actorFromRequest(req));
    res.status(201).json(role);
  } catch (err) {
    next(err);
  }
});

rolesRouter.delete("/roles/:id/users/:userId", async (req, res, next) => {
  try {
    const role = await roles.unassignUserFromRole(
      parseId(req.params.id),
      parseId(req.params.userId),
      actorFromRequest(req),
    );
    res.json(role);
  } catch (err) {
    next(err);
  }
});
