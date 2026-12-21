import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as releases from "./releases.service.js";

export const releasesRouter = Router();
releasesRouter.use(requireAuth);

// FR-REL
releasesRouter.post("/product-versions/:id/publish", async (req, res, next) => {
  try {
    const result = await releases.publishRelease(parseId(req.params.id), actorFromRequest(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
});
