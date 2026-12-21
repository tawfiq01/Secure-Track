import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { assertInstallationAccess } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "FR-DST";

// FR-DST (Step 6): a free-text "what's the status today" note, append-only —
// never edited or archived once posted, same as status_history/audit_logs.
// Not a status_history row: that table only carries enum transitions
// (old_value/new_value), not narrative text, and this is posted independent
// of any status actually changing.
export async function postDailyStatusUpdate(instanceId: bigint, note: string, actor: Actor) {
  if (!note.trim()) throw Errors.invalidValue("Give a status note");

  const instance = await prisma.affectedClientInstallation.findUnique({ where: { id: instanceId } });
  if (!instance || instance.isArchived) throw Errors.notFound();
  await assertInstallationAccess(instance.installationId, actor);

  const record = await prisma.dailyStatusUpdate.create({
    data: { instanceId, note: note.trim(), createdBy: actor.id },
  });

  await writeAuditLog({
    userId: actor.id,
    userName: actor.username,
    moduleCode: MODULE_CODE,
    action: "Create",
    recordType: "DailyStatusUpdate",
    recordId: record.id,
    newValue: { instanceId: instanceId.toString(), note: record.note },
  });

  return record;
}

export async function listDailyStatusUpdates(instanceId: bigint) {
  const instance = await prisma.affectedClientInstallation.findUnique({ where: { id: instanceId } });
  if (!instance || instance.isArchived) throw Errors.notFound();

  return prisma.dailyStatusUpdate.findMany({
    where: { instanceId },
    orderBy: { createdAt: "desc" },
  });
}
