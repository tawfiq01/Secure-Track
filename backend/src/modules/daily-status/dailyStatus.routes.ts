import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as dailyStatus from "./dailyStatus.service.js";

export const dailyStatusRouter = Router();
dailyStatusRouter.use(requireAuth);

const postStatusSchema = z.object({ note: z.string().min(1).max(1000) });

// FR-DST
dailyStatusRouter.post("/instances/:id/daily-status", async (req, res, next) => {
  try {
    const input = postStatusSchema.parse(req.body);
    const record = await dailyStatus.postDailyStatusUpdate(parseId(req.params.id), input.note, actorFromRequest(req));
    res.status(201).json(record);
  } catch (err) {
    next(err);
  }
});

dailyStatusRouter.get("/instances/:id/daily-status", async (req, res, next) => {
  try {
    const items = await dailyStatus.listDailyStatusUpdates(parseId(req.params.id));
    res.json({ items, total: items.length });
  } catch (err) {
    next(err);
  }
});
