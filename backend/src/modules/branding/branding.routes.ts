import { Router } from "express";
import multer from "multer";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { Errors } from "../../lib/errors.js";
import * as branding from "./branding.service.js";

export const brandingRouter = Router();

// 1 MB raw per image — generous for a logo/favicon, well below FR-IMP's
// 10 MB (that's a one-time data file; this is fetched on every page load,
// Login included, so kept deliberately small).
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1 * 1024 * 1024 } });

// Public, unlike every other route in this app: the Login page renders the
// logo/favicon before the user has a session, so this can't sit behind
// requireAuth. Only the write routes below do.
brandingRouter.get("/branding", async (_req, res, next) => {
  try {
    res.json(await branding.getBranding());
  } catch (err) {
    next(err);
  }
});

brandingRouter.post("/branding/logo", requireAuth, upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) throw Errors.invalidValue("No file was uploaded");
    const asset = await branding.setLogo({ buffer: req.file.buffer, mimeType: req.file.mimetype }, actorFromRequest(req));
    res.json(asset);
  } catch (err) {
    next(err);
  }
});

brandingRouter.delete("/branding/logo", requireAuth, async (req, res, next) => {
  try {
    await branding.clearLogo(actorFromRequest(req));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

brandingRouter.post("/branding/favicon", requireAuth, upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) throw Errors.invalidValue("No file was uploaded");
    const asset = await branding.setFavicon({ buffer: req.file.buffer, mimeType: req.file.mimetype }, actorFromRequest(req));
    res.json(asset);
  } catch (err) {
    next(err);
  }
});

brandingRouter.delete("/branding/favicon", requireAuth, async (req, res, next) => {
  try {
    await branding.clearFavicon(actorFromRequest(req));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});
