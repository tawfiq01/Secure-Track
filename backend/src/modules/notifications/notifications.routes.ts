import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as notifications from "./notifications.service.js";

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get("/notifications", async (req, res, next) => {
  try {
    const query = z.object({ unreadOnly: z.enum(["true", "false"]).optional() }).parse(req.query);
    const list = await notifications.listNotifications(actorFromRequest(req), query.unreadOnly === "true");
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.get("/notifications/unread-count", async (req, res, next) => {
  try {
    const count = await notifications.countUnread(actorFromRequest(req));
    res.json({ count });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.put("/notifications/:id/read", async (req, res, next) => {
  try {
    const notification = await notifications.markRead(parseId(req.params.id), actorFromRequest(req));
    res.json(notification);
  } catch (err) {
    next(err);
  }
});

notificationsRouter.put("/notifications/read-all", async (req, res, next) => {
  try {
    const result = await notifications.markAllRead(actorFromRequest(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
});
