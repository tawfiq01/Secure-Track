import { Router } from "express";
import { prisma } from "../../lib/prisma.js";
import { requireAuth } from "../../middleware/requireAuth.js";

export const environmentsRouter = Router();
environmentsRouter.use(requireAuth);

// FR-CLT-008: read-only here — the six standard environments are seeded at
// bootstrap (prisma/seed.ts); an "administrators may add more" endpoint is
// deferred until Administration (FR-ADM) is built.
environmentsRouter.get("/environments", async (_req, res, next) => {
  try {
    const list = await prisma.environment.findMany({
      where: { isArchived: false },
      orderBy: { sortOrder: "asc" },
    });
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});
