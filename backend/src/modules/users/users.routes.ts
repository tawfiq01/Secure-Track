import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as users from "./users.service.js";

export const usersRouter = Router();
usersRouter.use(requireAuth);

// Employee directory: every owner/assignee/approver field in the app
// (vulnerability owner, instance owner, remediation assignee, risk
// acceptance approver, ...) points at this same User table — there is no
// separate "Employee" entity.
usersRouter.get("/users", async (req, res, next) => {
  try {
    const query = z.object({ search: z.string().optional() }).parse(req.query);
    const list = await users.listUsers(query.search);
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().min(1).max(255),
  password: z.string().min(1),
  roleId: z.string().optional(),
  employeeId: z.string().max(30).optional(),
  team: z.string().max(100).optional(),
  department: z.string().max(100).optional(),
  division: z.string().max(100).optional(),
  designation: z.string().max(100).optional(),
  grade: z.string().max(100).optional(),
  reportingManagerId: z.string().optional(),
});

usersRouter.post("/users", async (req, res, next) => {
  try {
    const input = createUserSchema.parse(req.body);
    const user = await users.createUser(input, actorFromRequest(req));
    res.status(201).json(user);
  } catch (err) {
    next(err);
  }
});

const updateUserSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  email: z.string().min(1).max(255).optional(),
  password: z.string().min(1).optional(),
  employeeId: z.string().max(30).nullable().optional(),
  team: z.string().max(100).nullable().optional(),
  department: z.string().max(100).nullable().optional(),
  division: z.string().max(100).nullable().optional(),
  designation: z.string().max(100).nullable().optional(),
  grade: z.string().max(100).nullable().optional(),
  reportingManagerId: z.string().nullable().optional(),
});

usersRouter.put("/users/:id", async (req, res, next) => {
  try {
    const input = updateUserSchema.parse(req.body);
    const user = await users.updateUser(parseId(req.params.id), input, actorFromRequest(req));
    res.json(user);
  } catch (err) {
    next(err);
  }
});

const setStatusSchema = z.object({ status: z.enum(["Active", "Inactive"]) });

usersRouter.put("/users/:id/status", async (req, res, next) => {
  try {
    const { status } = setStatusSchema.parse(req.body);
    const user = await users.setUserStatus(parseId(req.params.id), status, actorFromRequest(req));
    res.json(user);
  } catch (err) {
    next(err);
  }
});
