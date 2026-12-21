import type { NextFunction, Request, Response } from "express";
import { getSessionUser } from "../modules/auth/auth.service.js";
import { Errors } from "../lib/errors.js";
import { env } from "../config/env.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: Awaited<ReturnType<typeof getSessionUser>>;
    }
  }
}

// NFR-SES-001: idle and absolute session timeouts. Idle is enforced here;
// absolute is enforced by the session store's own maxAge (see app.ts).
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return next(Errors.sessionExpired());
  }

  const idleLimitMs = env.SESSION_IDLE_TIMEOUT_MINUTES * 60_000;
  const lastActivity = req.session.lastActivityAt ?? Date.now();
  if (Date.now() - lastActivity > idleLimitMs) {
    req.session.destroy(() => undefined);
    return next(Errors.sessionExpired());
  }
  req.session.lastActivityAt = Date.now();

  const user = await getSessionUser(BigInt(req.session.userId));
  if (!user) {
    return next(Errors.sessionExpired());
  }

  req.user = user;
  next();
}
