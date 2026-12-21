import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import * as reminders from "./reminders.service.js";

export const remindersRouter = Router();
remindersRouter.use(requireAuth);

// FR-RMD
remindersRouter.get("/reminders", async (_req, res, next) => {
  try {
    const result = await reminders.listReminders();
    res.json(result);
  } catch (err) {
    next(err);
  }
});
