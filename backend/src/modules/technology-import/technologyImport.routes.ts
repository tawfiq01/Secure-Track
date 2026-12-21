import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { ImportMode } from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import { Errors } from "../../lib/errors.js";
import * as technologyImport from "./technologyImport.service.js";

export const technologyImportRouter = Router();
technologyImportRouter.use(requireAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

technologyImportRouter.get("/technology-imports", async (_req, res, next) => {
  try {
    const list = await technologyImport.listTechnologyImports();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

// Registered before the "/:id" route below so "template.csv"/"template.xlsx"
// aren't swallowed by it — same ordering reason as employeeImport.routes.ts.
technologyImportRouter.get("/technology-imports/template.csv", async (_req, res, next) => {
  try {
    const { buffer, contentType, fileName } = await technologyImport.buildImportTemplate("csv");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

technologyImportRouter.get("/technology-imports/template.xlsx", async (_req, res, next) => {
  try {
    const { buffer, contentType, fileName } = await technologyImport.buildImportTemplate("xlsx");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

technologyImportRouter.get("/technology-imports/:id", async (req, res, next) => {
  try {
    const job = await technologyImport.getTechnologyImport(parseId(req.params.id));
    res.json(job);
  } catch (err) {
    next(err);
  }
});

technologyImportRouter.post("/technology-imports", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) throw Errors.importFileInvalid("No file was uploaded");
    const lowerName = req.file.originalname.toLowerCase();
    const allowedExtensions = [".csv", ".xlsx", ".xls", ".xlsm"];
    if (!allowedExtensions.some((ext) => lowerName.endsWith(ext))) {
      throw Errors.importFileInvalid("Only .csv, .xlsx, .xls or .xlsm files are accepted");
    }
    const mode = z.nativeEnum(ImportMode).default(ImportMode.ValidRowsOnly).parse(req.body.mode || undefined);

    const job = await technologyImport.startTechnologyImport(
      { fileName: req.file.originalname, fileBuffer: req.file.buffer, mode },
      actorFromRequest(req),
    );
    res.status(201).json(job);
  } catch (err) {
    next(err);
  }
});

technologyImportRouter.post("/technology-imports/:id/commit", async (req, res, next) => {
  try {
    const job = await technologyImport.commitTechnologyImport(parseId(req.params.id), actorFromRequest(req));
    res.json(job);
  } catch (err) {
    next(err);
  }
});

technologyImportRouter.post("/technology-imports/:id/discard", async (req, res, next) => {
  try {
    const job = await technologyImport.discardTechnologyImport(parseId(req.params.id), actorFromRequest(req));
    res.json(job);
  } catch (err) {
    next(err);
  }
});
