import { ClientFindingStatus } from "@prisma/client";
import { Errors } from "./errors.js";

// FR-CRV-005: the 8-value DB enum lifecycle (see schema.prisma's comment on
// ClientFindingStatus for the prose-vs-dictionary discrepancy this
// simplifies). Closed is a valid destination from several states, but its
// extra data requirements (BR-006/FR-CRV-007) are checked by the caller
// (clientFindings.service.ts's closeClientFinding), not by this table.
const TRANSITIONS: Record<ClientFindingStatus, ClientFindingStatus[]> = {
  [ClientFindingStatus.Received]: [ClientFindingStatus.UnderReview, ClientFindingStatus.Rejected],
  [ClientFindingStatus.UnderReview]: [
    ClientFindingStatus.Disputed,
    ClientFindingStatus.InRemediation,
    ClientFindingStatus.Rejected,
  ],
  [ClientFindingStatus.Disputed]: [
    ClientFindingStatus.UnderReview,
    ClientFindingStatus.InRemediation,
    ClientFindingStatus.Rejected,
  ],
  [ClientFindingStatus.InRemediation]: [ClientFindingStatus.FixDelivered],
  [ClientFindingStatus.FixDelivered]: [ClientFindingStatus.RetestPending, ClientFindingStatus.Closed],
  [ClientFindingStatus.RetestPending]: [ClientFindingStatus.Closed, ClientFindingStatus.InRemediation],
  [ClientFindingStatus.Closed]: [],
  [ClientFindingStatus.Rejected]: [],
};

export function assertClientFindingTransition(from: ClientFindingStatus, to: ClientFindingStatus): void {
  if (from === to) return;
  const allowed = TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw Errors.invalidValue(
      `Cannot move this finding from ${from} to ${to}. Allowed next steps: ${allowed.join(", ") || "none"}`,
    );
  }
}
