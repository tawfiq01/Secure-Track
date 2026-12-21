import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as remediation from "./remediation.service.js";

export const remediationRouter = Router();
remediationRouter.use(requireAuth);

const assignRemediationSchema = z.object({
  assignedToUserId: z.string().min(1),
  assignedOn: z.string().optional(),
  plannedFixDate: z.string().optional(),
  fixVersionId: z.string().optional(),
  fixDescription: z.string().max(2000).optional(),
  rootCause: z.string().max(2000).optional(),
});

// FR-REM
remediationRouter.put("/vulnerabilities/:id/remediation", async (req, res, next) => {
  try {
    const input = assignRemediationSchema.parse(req.body);
    const record = await remediation.assignRemediation(parseId(req.params.id), input, actorFromRequest(req));
    res.json(record);
  } catch (err) {
    next(err);
  }
});

remediationRouter.get("/vulnerabilities/:id/remediation", async (req, res, next) => {
  try {
    const record = await remediation.getRemediation(parseId(req.params.id));
    res.json(record);
  } catch (err) {
    next(err);
  }
});
