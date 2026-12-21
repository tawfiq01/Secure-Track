import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as ownership from "./ownership.service.js";

export const ownershipRouter = Router();
ownershipRouter.use(requireAuth);

const reassignOwnerSchema = z.object({ ownerUserId: z.string().regex(/^\d+$/, "ownerUserId must be a numeric user id") });

// FR-OWN
ownershipRouter.put("/vulnerabilities/:id/owner", async (req, res, next) => {
  try {
    const input = reassignOwnerSchema.parse(req.body);
    const vulnerability = await ownership.reassignVulnerabilityOwner(
      parseId(req.params.id),
      BigInt(input.ownerUserId),
      actorFromRequest(req),
    );
    res.json(vulnerability);
  } catch (err) {
    next(err);
  }
});

ownershipRouter.put("/instances/:id/owner", async (req, res, next) => {
  try {
    const input = reassignOwnerSchema.parse(req.body);
    const instance = await ownership.assignInstanceOwner(parseId(req.params.id), BigInt(input.ownerUserId), actorFromRequest(req));
    res.json(instance);
  } catch (err) {
    next(err);
  }
});

ownershipRouter.put("/products/:id/owner", async (req, res, next) => {
  try {
    const input = reassignOwnerSchema.parse(req.body);
    const product = await ownership.reassignProductOwner(parseId(req.params.id), BigInt(input.ownerUserId), actorFromRequest(req));
    res.json(product);
  } catch (err) {
    next(err);
  }
});
