import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { env, isProduction } from "./config/env.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { productsRouter } from "./modules/products/products.routes.js";
import { technologiesRouter } from "./modules/technologies/technologies.routes.js";
import { dependenciesRouter } from "./modules/dependencies/dependencies.routes.js";
import { clientsRouter } from "./modules/clients/clients.routes.js";
import { environmentsRouter } from "./modules/environments/environments.routes.js";
import { vulnerabilitiesRouter } from "./modules/vulnerabilities/vulnerabilities.routes.js";
import { remediationRouter } from "./modules/remediation/remediation.routes.js";
import { releasesRouter } from "./modules/releases/releases.routes.js";
import { riskAcceptanceRouter } from "./modules/risk-acceptance/riskAcceptance.routes.js";
import { ownershipRouter } from "./modules/ownership/ownership.routes.js";
import { dailyStatusRouter } from "./modules/daily-status/dailyStatus.routes.js";
import { remindersRouter } from "./modules/reminders/reminders.routes.js";
import { managementBoardRouter } from "./modules/management-board/managementBoard.routes.js";
import { vaptRouter } from "./modules/vapt/vapt.routes.js";
import { clientFindingsRouter } from "./modules/client-findings/clientFindings.routes.js";
import { integrationsRouter } from "./modules/integrations/integrations.routes.js";
import { databasePermissionsRouter } from "./modules/database-permissions/databasePermissions.routes.js";
import { actionsRouter } from "./modules/actions/actions.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { employeeImportRouter } from "./modules/employee-import/employeeImport.routes.js";
import { technologyImportRouter } from "./modules/technology-import/technologyImport.routes.js";
import { rolesRouter } from "./modules/roles/roles.routes.js";
import { brandingRouter } from "./modules/branding/branding.routes.js";
import { errorHandler } from "./middleware/errorHandler.js";

const PgSession = connectPgSimple(session);

export function createApp() {
  const app = express();

  // NFR-SEC-003: standard security headers, CSP; SC-08: HSTS, TLS termination
  // is expected to happen at the reverse proxy (Section 23.3) in front of this.
  app.use(helmet());
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // API-12: every request carries a correlation id, echoed back and logged.
  app.use((req, res, next) => {
    const correlationId = req.get("x-correlation-id") ?? randomUUID();
    res.setHeader("x-correlation-id", correlationId);
    next();
  });

  const pgPool = new pg.Pool({ connectionString: env.DATABASE_URL });

  // API-02 / ADR-08: server-side session cookie, not a browser-stored token.
  // NFR-SES-001/002: absolute timeout via maxAge; Secure/HttpOnly/SameSite;
  // idle timeout is enforced separately in requireAuth.
  app.use(
    session({
      // createTableIfMissing is off: the table is now a tracked Prisma model
      // (schema.prisma) so migrations own its lifecycle, not this library.
      store: new PgSession({ pool: pgPool, tableName: "session", createTableIfMissing: false }),
      name: "securetrack.sid",
      secret: env.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      rolling: false,
      cookie: {
        httpOnly: true,
        secure: isProduction,
        sameSite: "lax",
        maxAge: env.SESSION_ABSOLUTE_TIMEOUT_MINUTES * 60_000,
      },
    }),
  );

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/api/v1/auth", authRouter);
  // Registered before every other /api/v1 router: each of those applies
  // requireAuth as blanket router-level middleware with no sub-path (e.g.
  // usersRouter.use(requireAuth)), which — since they all share the same
  // /api/v1 mount prefix — would otherwise intercept an unauthenticated
  // GET /branding before Express ever reaches this router's own route for
  // it. brandingRouter's own write routes still gate themselves with
  // requireAuth individually; only its GET is meant to be public.
  app.use("/api/v1", brandingRouter);
  app.use("/api/v1", usersRouter);
  app.use("/api/v1", productsRouter);
  app.use("/api/v1", technologiesRouter);
  app.use("/api/v1", dependenciesRouter);
  app.use("/api/v1", clientsRouter);
  app.use("/api/v1", environmentsRouter);
  app.use("/api/v1", vulnerabilitiesRouter);
  app.use("/api/v1", remediationRouter);
  app.use("/api/v1", releasesRouter);
  app.use("/api/v1", riskAcceptanceRouter);
  app.use("/api/v1", ownershipRouter);
  app.use("/api/v1", dailyStatusRouter);
  app.use("/api/v1", remindersRouter);
  app.use("/api/v1", managementBoardRouter);
  app.use("/api/v1", vaptRouter);
  app.use("/api/v1", clientFindingsRouter);
  app.use("/api/v1", integrationsRouter);
  app.use("/api/v1", databasePermissionsRouter);
  app.use("/api/v1", actionsRouter);
  app.use("/api/v1", notificationsRouter);
  app.use("/api/v1", dashboardRouter);
  app.use("/api/v1", reportsRouter);
  app.use("/api/v1", employeeImportRouter);
  app.use("/api/v1", technologyImportRouter);
  app.use("/api/v1", rolesRouter);

  app.use(errorHandler);

  return app;
}
