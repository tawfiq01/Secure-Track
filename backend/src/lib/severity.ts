import { Severity } from "@prisma/client";

// BR-011: CVSS v3.x score to severity band. 0.0 or no score at all is
// Informational; everything else follows the published FIRST.org bands.
export function severityFromCvss(score: number | null | undefined): Severity {
  if (score === null || score === undefined) return Severity.Info;
  if (score >= 9.0) return Severity.Critical;
  if (score >= 7.0) return Severity.High;
  if (score >= 4.0) return Severity.Medium;
  if (score > 0.0) return Severity.Low;
  return Severity.Info;
}
