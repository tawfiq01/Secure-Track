import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import * as dashboard from "./dashboard.service.js";

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

dashboardRouter.get("/dashboard", async (_req, res, next) => {
  try {
    const result = await dashboard.getDashboard();
    res.json(result);
  } catch (err) {
    next(err);
  }
});
