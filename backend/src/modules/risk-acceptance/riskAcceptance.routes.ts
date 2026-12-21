import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as riskAcceptance from "./riskAcceptance.service.js";

export const riskAcceptanceRouter = Router();
riskAcceptanceRouter.use(requireAuth);

const acceptRiskSchema = z.object({
  justification: z.string().min(1).max(2000),
  expiresOn: z.string().min(1),
});

// FR-NFX: a single save, straight to Active — no separate approval step.
riskAcceptanceRouter.put("/instances/:id/risk-acceptance/accept", async (req, res, next) => {
  try {
    const input = acceptRiskSchema.parse(req.body);
    const record = await riskAcceptance.acceptRisk(parseId(req.params.id), input, actorFromRequest(req));
    res.json(record);
  } catch (err) {
    next(err);
  }
});

const revokeAcceptanceSchema = z.object({
  reason: z.string().min(1).max(500),
});

riskAcceptanceRouter.put("/instances/:id/risk-acceptance/revoke", async (req, res, next) => {
  try {
    const input = revokeAcceptanceSchema.parse(req.body);
    const instance = await riskAcceptance.revokeAcceptance(parseId(req.params.id), input, actorFromRequest(req));
    res.json(instance);
  } catch (err) {
    next(err);
  }
});

riskAcceptanceRouter.get("/instances/:id/risk-acceptance", async (req, res, next) => {
  try {
    const record = await riskAcceptance.getAcceptance(parseId(req.params.id));
    res.json(record);
  } catch (err) {
    next(err);
  }
});

// Manually-triggered bulk job (no cron infrastructure yet — see CLAUDE.md
// Step 5 deferrals): flips any Active acceptance whose expiresOn has passed
// to Expired, same pattern as Step 3's overdue computation being live rather
// than batch-refreshed.
riskAcceptanceRouter.post("/risk-acceptances/expire-check", async (req, res, next) => {
  try {
    const result = await riskAcceptance.expireAcceptances(actorFromRequest(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
});
