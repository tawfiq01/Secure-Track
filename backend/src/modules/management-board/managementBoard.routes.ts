import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import * as managementBoard from "./managementBoard.service.js";

export const managementBoardRouter = Router();
managementBoardRouter.use(requireAuth);

// FR-MGB (CR-01, Appendix A)
managementBoardRouter.get("/management-board", async (_req, res, next) => {
  try {
    const rows = await managementBoard.getManagementBoard();
    res.json({ items: rows });
  } catch (err) {
    next(err);
  }
});
