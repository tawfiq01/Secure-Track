import { Router } from "express";
import { z } from "zod";
import {
  ActionPriority,
  ActionStatus,
  ClientFindingStatus,
  ClosureStatus,
  FixationStatus,
  IntegrationRiskLevel,
  IntegrationType,
  Severity,
} from "@prisma/client";
import { requireAuth } from "../../middleware/requireAuth.js";
import { toCsv } from "../../lib/csv.js";
import * as vulnerabilities from "../vulnerabilities/vulnerabilities.service.js";
import * as actions from "../actions/actions.service.js";
import * as integrations from "../integrations/integrations.service.js";
import * as clientFindings from "../client-findings/clientFindings.service.js";

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

function sendCsv(res: import("express").Response, filename: string, csv: string) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csv);
}

// FR-RPT: CSV export over the existing vulnerability list filters, no report catalogue/builder.
reportsRouter.get("/reports/vulnerabilities.csv", async (req, res, next) => {
  try {
    const query = z
      .object({
        productId: z.string().optional(),
        severity: z.nativeEnum(Severity).optional(),
        fixationStatus: z.nativeEnum(FixationStatus).optional(),
        closureStatus: z.nativeEnum(ClosureStatus).optional(),
        ownerUserId: z.string().optional(),
        search: z.string().optional(),
      })
      .parse(req.query);
    const rows = await vulnerabilities.listVulnerabilities(query);
    const csv = toCsv(rows, [
      { header: "Code", value: (r) => r.vulnerabilityCode },
      { header: "Title", value: (r) => r.title },
      { header: "Product id", value: (r) => r.productId.toString() },
      { header: "Severity", value: (r) => r.internalSeverity },
      { header: "CVE", value: (r) => r.cveId },
      { header: "CWE", value: (r) => r.cweId },
      { header: "Fixation status", value: (r) => r.fixationStatus },
      { header: "Closure status", value: (r) => r.closureStatus },
      { header: "Owner user id", value: (r) => r.ownerUserId?.toString() },
      { header: "Discovered on", value: (r) => r.discoveredOn?.toISOString() },
    ]);
    sendCsv(res, "vulnerabilities.csv", csv);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get("/reports/actions.csv", async (req, res, next) => {
  try {
    const query = z
      .object({
        responsiblePersonId: z.string().optional(),
        status: z.nativeEnum(ActionStatus).optional(),
        priority: z.nativeEnum(ActionPriority).optional(),
        clientId: z.string().optional(),
        productId: z.string().optional(),
      })
      .parse(req.query);
    const rows = await actions.listActions(query);
    const csv = toCsv(rows, [
      { header: "Code", value: (r) => r.actionCode },
      { header: "Title", value: (r) => r.actionTitle },
      { header: "Priority", value: (r) => r.priority },
      { header: "Status", value: (r) => r.status },
      { header: "Trigger rule", value: (r) => r.triggerRule },
      { header: "Responsible", value: (r) => r.responsiblePerson?.displayName },
      { header: "Client", value: (r) => r.client?.name },
      { header: "Product", value: (r) => r.product?.name },
      { header: "Due date", value: (r) => r.dueDate?.toISOString() },
      { header: "Progress %", value: (r) => r.progressPercentage },
    ]);
    sendCsv(res, "actions.csv", csv);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get("/reports/integrations.csv", async (req, res, next) => {
  try {
    const query = z
      .object({
        productId: z.string().optional(),
        clientId: z.string().optional(),
        integrationType: z.nativeEnum(IntegrationType).optional(),
        riskLevel: z.nativeEnum(IntegrationRiskLevel).optional(),
      })
      .parse(req.query);
    const rows = await integrations.listIntegrations(query);
    const csv = toCsv(rows, [
      { header: "Code", value: (r) => r.integrationCode },
      { header: "Name", value: (r) => r.integrationName },
      { header: "Type", value: (r) => r.integrationType },
      { header: "Product", value: (r) => r.product?.name },
      { header: "Risk points", value: (r) => r.riskPoints },
      { header: "Risk level", value: (r) => r.riskLevel },
      { header: "Vendor support status", value: (r) => r.vendorSupportStatus },
      { header: "Certificate expiry", value: (r) => r.certificateExpiryDate?.toISOString() },
    ]);
    sendCsv(res, "integrations.csv", csv);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get("/reports/client-findings.csv", async (req, res, next) => {
  try {
    const query = z
      .object({
        clientId: z.string().optional(),
        status: z.nativeEnum(ClientFindingStatus).optional(),
        search: z.string().optional(),
      })
      .parse(req.query);
    const rows = await clientFindings.listClientFindings(query);
    const csv = toCsv(rows, [
      { header: "Client", value: (r) => r.client?.name },
      { header: "Client reference", value: (r) => r.clientReference },
      { header: "Vulnerability", value: (r) => r.vulnerability?.title },
      { header: "Status", value: (r) => r.status },
      { header: "Reported on", value: (r) => r.reportedOn?.toISOString() },
    ]);
    sendCsv(res, "client-findings.csv", csv);
  } catch (err) {
    next(err);
  }
});
