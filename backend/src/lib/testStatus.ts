import { TestStatus } from "@prisma/client";
import { Errors } from "./errors.js";

// FR-VAPT: the test lifecycle. RetestingRequired and RetestingCompleted are
// deliberately absent as destinations here — they are reached only through
// requestRetest and the linked retest's own completion (vapt.service.ts),
// never through the generic updateTestStatus endpoint.
const TRANSITIONS: Record<TestStatus, TestStatus[]> = {
  [TestStatus.Planned]: [TestStatus.InProgress],
  [TestStatus.InProgress]: [TestStatus.Completed, TestStatus.PartiallyTested],
  [TestStatus.PartiallyTested]: [TestStatus.InProgress, TestStatus.Completed],
  [TestStatus.Completed]: [],
  [TestStatus.RetestingRequired]: [],
  [TestStatus.RetestingCompleted]: [],
};

export function assertTestTransition(from: TestStatus, to: TestStatus): void {
  if (from === to) return;
  const allowed = TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw Errors.invalidValue(
      `Cannot move test status from ${from} to ${to}. Allowed next steps: ${allowed.join(", ") || "none"}`,
    );
  }
}
