import { FixationStatus } from "@prisma/client";
import { Errors } from "./errors.js";

// BR-013: the fixation lifecycle is validated here, not just by the enum —
// an enum can't express "QaFailed can only come from QaPending" or stop a
// Released issue from silently going back to InProgress. Reopened exists so
// a regression keeps its own history entry instead of overwriting Released.
const TRANSITIONS: Record<FixationStatus, FixationStatus[]> = {
  [FixationStatus.Open]: [FixationStatus.UnderReview, FixationStatus.FalsePositive, FixationStatus.NonFixable],
  [FixationStatus.UnderReview]: [
    FixationStatus.Open,
    FixationStatus.Confirmed,
    FixationStatus.FalsePositive,
    FixationStatus.NonFixable,
  ],
  [FixationStatus.Confirmed]: [FixationStatus.Assigned, FixationStatus.Deferred, FixationStatus.NonFixable],
  [FixationStatus.Assigned]: [FixationStatus.InProgress, FixationStatus.Deferred],
  [FixationStatus.InProgress]: [FixationStatus.FixDeveloped, FixationStatus.Deferred],
  [FixationStatus.FixDeveloped]: [FixationStatus.QaPending],
  [FixationStatus.QaPending]: [FixationStatus.QaPassed, FixationStatus.QaFailed],
  [FixationStatus.QaFailed]: [FixationStatus.InProgress],
  [FixationStatus.QaPassed]: [FixationStatus.ReadyForRelease],
  [FixationStatus.ReadyForRelease]: [FixationStatus.Released, FixationStatus.QaFailed],
  [FixationStatus.Released]: [FixationStatus.Reopened],
  [FixationStatus.Deferred]: [FixationStatus.Assigned, FixationStatus.NonFixable],
  [FixationStatus.NonFixable]: [FixationStatus.Reopened],
  [FixationStatus.FalsePositive]: [FixationStatus.Reopened],
  [FixationStatus.Reopened]: [FixationStatus.UnderReview, FixationStatus.Assigned],
};

export function assertFixationTransition(from: FixationStatus, to: FixationStatus): void {
  if (from === to) return;
  const allowed = TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw Errors.invalidValue(
      `Cannot move fixation status from ${from} to ${to}. Allowed next steps: ${allowed.join(", ") || "none"}`,
    );
  }
}
