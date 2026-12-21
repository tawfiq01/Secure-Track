import { ActionPriority } from "@prisma/client";
import { addDays } from "./sla.js";

// BR-039/FR-ACT-006: default due-date offset in days, by priority.
const DEFAULT_SLA_DAYS: Record<ActionPriority, number> = {
  [ActionPriority.P1]: 3,
  [ActionPriority.P2]: 7,
  [ActionPriority.P3]: 30,
  [ActionPriority.P4]: 90,
};

export function defaultDueDate(priority: ActionPriority, from: Date = new Date()): Date {
  return addDays(from, DEFAULT_SLA_DAYS[priority]);
}
