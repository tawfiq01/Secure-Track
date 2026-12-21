// Small presentation helpers shared by the page components: map a status or
// severity string coming from the API to one of the badge tones defined in
// styles/global.css. Keyword-based rather than an exhaustive per-enum table,
// since several modules (deployment, verification, acceptance, fixation...)
// each have their own status enum and new ones keep getting added.
export type Tone = "danger" | "warning" | "caution" | "info" | "success" | "neutral";

const SEVERITY_TONE: Record<string, Tone> = {
  Critical: "danger",
  High: "warning",
  Medium: "caution",
  Low: "info",
};

export function severityTone(value: string): Tone {
  return SEVERITY_TONE[value] ?? "neutral";
}

const DANGER_WORDS = [
  "Fail",
  "Reopened",
  "Revoked",
  "NonFixable",
  "FalsePositive",
  "RolledBack",
  "Expired",
  "Locked",
  "Suspended",
  "Archived",
  "Overdue",
];
const SUCCESS_WORDS = [
  "Passed",
  "Verified",
  "Confirmed",
  "Active",
  "Released",
  "Closed",
  "Resolved",
  "Approved",
  "Current",
];
const PENDING_WORDS = [
  "Pending",
  "InProgress",
  "UnderReview",
  "Scheduled",
  "Requested",
  "WaitingClientApproval",
  "Assigned",
  "Deferred",
  "NotStarted",
  "NotPlanned",
];

export function statusTone(value: string): Tone {
  if (DANGER_WORDS.some((w) => value.includes(w))) return "danger";
  if (SUCCESS_WORDS.some((w) => value.includes(w))) return "success";
  if (PENDING_WORDS.some((w) => value.includes(w))) return "warning";
  return "neutral";
}

export function badgeClass(tone: Tone): string {
  return `badge badge-${tone}`;
}

// Splits a PascalCase enum value ("WaitingClientApproval") into words
// ("Waiting Client Approval") so table cells read as normal text.
export function humanize(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

// FR-DB-001: instanceReference is optional — fall back to the
// application/environment pair, then a bare id, so the register/account
// screens always show something meaningful instead of a blank cell.
export function databaseInstanceLabel(instance?: {
  id: string;
  instanceReference: string | null;
  application?: { name: string } | null;
  environment?: { name: string } | null;
}): string {
  if (!instance) return "—";
  if (instance.instanceReference) return instance.instanceReference;
  const app = instance.application?.name;
  const env = instance.environment?.name;
  if (app && env) return `${app} (${env})`;
  return `Instance #${instance.id}`;
}
