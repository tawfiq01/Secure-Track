import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { ImportMode } from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import { Errors } from "../../lib/errors.js";
import * as employeeImport from "./employeeImport.service.js";

export const employeeImportRouter = Router();
employeeImportRouter.use(requireAuth);

// FR-IMP's own stated cap is 10 MB / 20,000 rows — the file-size half of
// that is enforced here; the row-count half in the service (MAX_ROWS).
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

employeeImportRouter.get("/employee-imports", async (_req, res, next) => {
  try {
    const list = await employeeImport.listEmployeeImports();
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

// FR-IMP-001: downloadable templates, registered before the "/:id" route
// below so "template.csv"/"template.xlsx" aren't swallowed by it.
employeeImportRouter.get("/employee-imports/template.csv", async (_req, res, next) => {
  try {
    const { buffer, contentType, fileName } = await employeeImport.buildImportTemplate("csv");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

employeeImportRouter.get("/employee-imports/template.xlsx", async (_req, res, next) => {
  try {
    const { buffer, contentType, fileName } = await employeeImport.buildImportTemplate("xlsx");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

employeeImportRouter.get("/employee-imports/:id", async (req, res, next) => {
  try {
    const job = await employeeImport.getEmployeeImport(parseId(req.params.id));
    res.json(job);
  } catch (err) {
    next(err);
  }
});

employeeImportRouter.post("/employee-imports", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) throw Errors.importFileInvalid("No file was uploaded");
    const lowerName = req.file.originalname.toLowerCase();
    const allowedExtensions = [".csv", ".xlsx", ".xls", ".xlsm"];
    if (!allowedExtensions.some((ext) => lowerName.endsWith(ext))) {
      throw Errors.importFileInvalid("Only .csv, .xlsx, .xls or .xlsm files are accepted");
    }
    const mode = z.nativeEnum(ImportMode).default(ImportMode.ValidRowsOnly).parse(req.body.mode || undefined);

    const job = await employeeImport.startEmployeeImport(
      { fileName: req.file.originalname, fileBuffer: req.file.buffer, mode },
      actorFromRequest(req),
    );
    res.status(201).json(job);
  } catch (err) {
    next(err);
  }
});

employeeImportRouter.post("/employee-imports/:id/commit", async (req, res, next) => {
  try {
    const job = await employeeImport.commitEmployeeImport(parseId(req.params.id), actorFromRequest(req));
    res.json(job);
  } catch (err) {
    next(err);
  }
});

employeeImportRouter.post("/employee-imports/:id/discard", async (req, res, next) => {
  try {
    const job = await employeeImport.discardEmployeeImport(parseId(req.params.id), actorFromRequest(req));
    res.json(job);
  } catch (err) {
    next(err);
  }
});
