import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/requireAuth.js";
import { actorFromRequest } from "../../lib/actor.js";
import { parseId } from "../../lib/ids.js";
import * as clients from "./clients.service.js";

export const clientsRouter = Router();
clientsRouter.use(requireAuth);

const clientStatus = z.enum(["Onboarding", "Active", "Inactive"]);
const hostingType = z.enum(["ClientOnPremise", "ClientCloud", "EraHosted"]);
const clientProductSupportStatus = z.enum(["Active", "Suspended", "Ended"]);

// FR-CLT-001
const createClientSchema = z.object({
  name: z.string().min(1).max(200),
  code: z.string().min(1),
  clientCategory: z.string().min(1).max(30),
  relationshipOwnerId: z.string().optional(),
  country: z.string().max(60).optional(),
  securityContactName: z.string().max(120).optional(),
  securityContactEmail: z.string().email().optional(),
  confirmationRequired: z.boolean().optional(),
  contractReference: z.string().max(80).optional(),
});

clientsRouter.get("/clients", async (req, res, next) => {
  try {
    const query = z
      .object({ search: z.string().optional(), status: clientStatus.optional(), productIds: z.string().optional() })
      .parse(req.query);
    const productIds = query.productIds
      ? query.productIds
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
          .map((id) => parseId(id))
      : undefined;
    const list = await clients.listClients({ search: query.search, status: query.status, productIds });
    res.json({ items: list, total: list.length });
  } catch (err) {
    next(err);
  }
});

clientsRouter.post("/clients", async (req, res, next) => {
  try {
    const input = createClientSchema.parse(req.body);
    const client = await clients.createClient(input, actorFromRequest(req));
    res.status(201).json(client);
  } catch (err) {
    next(err);
  }
});

clientsRouter.get("/clients/:id", async (req, res, next) => {
  try {
    const client = await clients.getClient(parseId(req.params.id));
    res.json(client);
  } catch (err) {
    next(err);
  }
});

// FR-CLT-002/003 + BR-008: creating an installation is how a product gets
// assigned to a client in this API (see clients.service.ts for why that's a
// single atomic step rather than two separate ones).
const createInstallationSchema = z.object({
  applicationId: z.string().min(1),
  environmentId: z.string().min(1),
  deployedVersionId: z.string().optional(),
  hostingType: hostingType.optional(),
  baseUrl: z.string().url().optional(),
  goLiveDate: z.string().optional(),
  supportOwnerId: z.string().optional(),
});

clientsRouter.post("/clients/:id/installations", async (req, res, next) => {
  try {
    const input = createInstallationSchema.parse(req.body);
    const installation = await clients.createInstallation(
      parseId(req.params.id),
      input,
      actorFromRequest(req),
    );
    res.status(201).json(installation);
  } catch (err) {
    next(err);
  }
});

const updateClientProductSchema = z.object({
  contractReference: z.string().max(80).optional(),
  startDate: z.string().optional(),
  supportStatus: clientProductSupportStatus.optional(),
});

clientsRouter.put("/clients/:id/products/:clientProductId", async (req, res, next) => {
  try {
    const input = updateClientProductSchema.parse(req.body);
    const clientProduct = await clients.updateClientProduct(
      parseId(req.params.id),
      parseId(req.params.clientProductId),
      input,
      actorFromRequest(req),
    );
    res.json(clientProduct);
  } catch (err) {
    next(err);
  }
});

clientsRouter.post("/clients/:id/products/:clientProductId/archive", async (req, res, next) => {
  try {
    const clientProduct = await clients.archiveClientProduct(
      parseId(req.params.id),
      parseId(req.params.clientProductId),
      actorFromRequest(req),
    );
    res.json(clientProduct);
  } catch (err) {
    next(err);
  }
});

clientsRouter.get("/installations/:id", async (req, res, next) => {
  try {
    const installation = await clients.getInstallation(parseId(req.params.id));
    res.json(installation);
  } catch (err) {
    next(err);
  }
});

const overrideTechnologySchema = z.object({
  technologyVersionId: z.string().min(1),
  overrideReason: z.string().min(1).max(500),
});

// FR-CLT-005
clientsRouter.put("/installation-technologies/:id/override", async (req, res, next) => {
  try {
    const input = overrideTechnologySchema.parse(req.body);
    const row = await clients.overrideInstallationTechnology(
      parseId(req.params.id),
      input,
      actorFromRequest(req),
    );
    res.json(row);
  } catch (err) {
    next(err);
  }
});

clientsRouter.post("/installation-technologies/:id/reset-to-baseline", async (req, res, next) => {
  try {
    const row = await clients.resetInstallationTechnologyToBaseline(
      parseId(req.params.id),
      actorFromRequest(req),
    );
    res.json(row);
  } catch (err) {
    next(err);
  }
});

const overrideDependencySchema = z.object({
  installedVersion: z.string().min(1).max(40),
  overrideReason: z.string().min(1).max(500),
});

clientsRouter.put("/client-dependency-versions/:id/override", async (req, res, next) => {
  try {
    const input = overrideDependencySchema.parse(req.body);
    const row = await clients.overrideClientDependencyVersion(
      parseId(req.params.id),
      input,
      actorFromRequest(req),
    );
    res.json(row);
  } catch (err) {
    next(err);
  }
});

clientsRouter.post("/client-dependency-versions/:id/reset-to-baseline", async (req, res, next) => {
  try {
    const row = await clients.resetClientDependencyVersion(parseId(req.params.id), actorFromRequest(req));
    res.json(row);
  } catch (err) {
    next(err);
  }
});
