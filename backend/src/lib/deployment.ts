import { ConfirmationStatus, DeploymentStatus, VerificationStatus } from "@prisma/client";
import { Errors } from "./errors.js";

// FR-DPL: the 11-value deployment lifecycle (Section 14.12), validated here
// rather than by the enum alone — a rolled-back or failed deployment must go
// back through scheduling, and nothing can jump straight to ClientConfirmed.
const DEPLOYMENT_TRANSITIONS: Record<DeploymentStatus, DeploymentStatus[]> = {
  [DeploymentStatus.NotPlanned]: [DeploymentStatus.PendingScheduling],
  [DeploymentStatus.PendingScheduling]: [DeploymentStatus.WaitingClientApproval, DeploymentStatus.Scheduled],
  [DeploymentStatus.WaitingClientApproval]: [DeploymentStatus.Scheduled, DeploymentStatus.PendingScheduling],
  [DeploymentStatus.Scheduled]: [
    DeploymentStatus.UatDeployed,
    DeploymentStatus.ProductionDeployed,
    DeploymentStatus.DeploymentFailed,
  ],
  [DeploymentStatus.UatDeployed]: [DeploymentStatus.ProductionDeployed, DeploymentStatus.DeploymentFailed],
  [DeploymentStatus.ProductionDeployed]: [DeploymentStatus.VerificationPending, DeploymentStatus.RolledBack],
  [DeploymentStatus.DeploymentFailed]: [DeploymentStatus.Scheduled],
  [DeploymentStatus.RolledBack]: [DeploymentStatus.Scheduled],
  [DeploymentStatus.VerificationPending]: [DeploymentStatus.Verified, DeploymentStatus.RolledBack],
  [DeploymentStatus.Verified]: [DeploymentStatus.ClientConfirmed, DeploymentStatus.RolledBack],
  [DeploymentStatus.ClientConfirmed]: [DeploymentStatus.RolledBack],
};

export function assertDeploymentTransition(from: DeploymentStatus, to: DeploymentStatus): void {
  if (from === to) return;
  const allowed = DEPLOYMENT_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw Errors.invalidValue(
      `Cannot move deployment status from ${from} to ${to}. Allowed next steps: ${allowed.join(", ") || "none"}`,
    );
  }
}

// FR-VER: Passed can regress to Pending (a later regression needs
// re-verification); Failed always goes back to Pending for a retry.
const VERIFICATION_TRANSITIONS: Record<VerificationStatus, VerificationStatus[]> = {
  [VerificationStatus.NotStarted]: [VerificationStatus.Pending],
  [VerificationStatus.Pending]: [VerificationStatus.Passed, VerificationStatus.Failed],
  [VerificationStatus.Failed]: [VerificationStatus.Pending],
  [VerificationStatus.Passed]: [VerificationStatus.Pending],
};

export function assertVerificationTransition(from: VerificationStatus, to: VerificationStatus): void {
  if (from === to) return;
  const allowed = VERIFICATION_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw Errors.invalidValue(
      `Cannot move verification status from ${from} to ${to}. Allowed next steps: ${allowed.join(", ") || "none"}`,
    );
  }
}

// ConfirmationStatus has no real transition table: NotRequired is a fixed
// starting state for a client that never needs confirmation (BR-006); the
// only path for one that does is Pending -> Confirmed.
export function assertConfirmationTransition(from: ConfirmationStatus, to: ConfirmationStatus): void {
  if (from === to) return;
  if (from === ConfirmationStatus.Pending && to === ConfirmationStatus.Confirmed) return;
  throw Errors.invalidValue(`Cannot move confirmation status from ${from} to ${to}`);
}
