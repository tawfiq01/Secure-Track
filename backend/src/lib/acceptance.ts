import { AcceptanceStatus } from "@prisma/client";
import { Errors } from "./errors.js";

// FR-NFX: the risk-acceptance lifecycle, validated here rather than by the
// enum alone. Simplified per business decision: accepting risk is a single
// save, not a request that a separate person approves — acceptRisk()
// (riskAcceptance.service.ts) moves straight to Active. Once Active it can
// only end by expiring (time-based) or being revoked (a human decision);
// neither of those are user-chosen "next status" values, they're the
// outcome of a specific action (expireAcceptances / revokeAcceptance).
// Requested stays a legal source state (not a target any caller writes
// anymore) only so any pre-existing row left in it by the old two-step flow
// can still be resolved straight to Active or back to None.
const TRANSITIONS: Record<AcceptanceStatus, AcceptanceStatus[]> = {
  [AcceptanceStatus.None]: [AcceptanceStatus.Active],
  [AcceptanceStatus.Requested]: [AcceptanceStatus.Active, AcceptanceStatus.None],
  [AcceptanceStatus.Active]: [AcceptanceStatus.Revoked, AcceptanceStatus.Expired],
  [AcceptanceStatus.Expired]: [AcceptanceStatus.Active, AcceptanceStatus.None],
  [AcceptanceStatus.Revoked]: [AcceptanceStatus.Active, AcceptanceStatus.None],
};

export function assertAcceptanceTransition(from: AcceptanceStatus, to: AcceptanceStatus): void {
  if (from === to) return;
  const allowed = TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw Errors.invalidValue(
      `Cannot move risk acceptance status from ${from} to ${to}. Allowed next steps: ${allowed.join(", ") || "none"}`,
    );
  }
}
