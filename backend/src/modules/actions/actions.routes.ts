import { Router } from "express";
import { z } from "zod";
import { ActionPriority, ActionStatus } from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as actions from "./actions.service.js";

export const actionsRouter = Router();
actionsRouter.use(requireAuth);

const actionPriority = z.nativeEnum(ActionPriority);
const actionStatus = z.nativeEnum(ActionStatus);

const createManualActionSchema = z.object({
  actionTitle: z.string().min(1).max(250),
  relatedModule: z.string().min(1).max(40),
  relatedRecordType: z.string().min(1).max(40),
  relatedRecordId: z.string().min(1),
  clientId: z.string().optional(),
  productId: z.string().optional(),
  priority: actionPriority,
  description: z.string().optional(),
  responsiblePersonId: z.string().min(1),
  dueDate: z.string().optional(),
});

actionsRouter.get("/actions", async (req, res, next) => {
  try {
    const query = z
      .object({
        responsiblePersonId: z.string().optional(),
        status: actionStatus.optional(),
        priority: actionPriority.optional(),
        overdueOnly: z.enum(["true", "false"]).optional(),
        clientId: z.string().optional(),
        productId: z.string().optional(),
        mine: z.enum(["true", "false"]).optional(),
      })
      .parse(req.query);
    const actor = actorFromRequest(req);
    const list = await actions.listActions({
      ...query,
      responsiblePersonId: query.mine === "true" ? actor.id.toString() : query.responsiblePersonId,
      overdueOnly: query.overdueOnly === "true",
    });
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

actionsRouter.post("/actions", async (req, res, next) => {
  try {
    const input = createManualActionSchema.parse(req.body);
    const action = await actions.createManualAction(input, actorFromRequest(req));
    res.status(201).json(action);
  } catch (err) {
    next(err);
  }
});

// FR-ACT-001: manually-triggered recompute of the AR-01..AR-14 rules — no
// nightly job exists (see CLAUDE.md).
actionsRouter.post("/actions/recompute", async (req, res, next) => {
  try {
    const result = await actions.recomputeAutomaticActions(actorFromRequest(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

actionsRouter.get("/actions/:id", async (req, res, next) => {
  try {
    const action = await actions.getAction(parseId(req.params.id));
    res.json(action);
  } catch (err) {
    next(err);
  }
});

const updateActionSchema = z.object({
  status: actionStatus.optional(),
  progressPercentage: z.number().min(0).max(100).optional(),
  completionEvidence: z.string().max(500).optional(),
  remarks: z.string().optional(),
});

actionsRouter.put("/actions/:id", async (req, res, next) => {
  try {
    const input = updateActionSchema.parse(req.body);
    const action = await actions.updateAction(parseId(req.params.id), input, actorFromRequest(req));
    res.json(action);
  } catch (err) {
    next(err);
  }
});
