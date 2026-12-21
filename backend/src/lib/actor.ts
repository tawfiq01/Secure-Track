import type { Request } from "express";
import { Errors } from "./errors.js";

// Every service function that writes an audit entry needs both the actor's
// id (for the FK) and display name (so audit_logs.user_name stays readable
// even if the user is later archived — see audit_logs' comment in
// schema.prisma). Lifted into one helper so routes don't each re-derive it.
export interface Actor {
  id: bigint;
  username: string;
}

export function actorFromRequest(req: Request): Actor {
  if (!req.user) throw Errors.sessionExpired();
  return { id: BigInt(req.user.id), username: req.user.username };
}
