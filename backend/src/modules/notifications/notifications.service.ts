import { NotificationType, type Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { Errors } from "../../lib/errors.js";
import type { Actor } from "../../lib/actor.js";

type Executor = PrismaClient | Prisma.TransactionClient;

// FR-NTF-001 (the only Must item in Section 14.19; see CLAUDE.md for why
// email/digest/preferences/escalation are all deferred). Any module that
// wants to raise an in-app notification calls this — today that is just
// actions.service.ts on a new assignment, the "main event" FR-NTF-001's own
// acceptance criteria describe.
export async function notify(
  db: Executor,
  input: {
    recipientUserId: bigint;
    notificationType: NotificationType;
    message: string;
    relatedRecordType?: string;
    relatedRecordId?: bigint;
    createdBy?: bigint;
  },
) {
  return db.notification.create({
    data: {
      recipientUserId: input.recipientUserId,
      notificationType: input.notificationType,
      message: input.message,
      relatedRecordType: input.relatedRecordType,
      relatedRecordId: input.relatedRecordId,
      createdBy: input.createdBy,
    },
  });
}

export async function listNotifications(actor: Actor, onlyUnread: boolean) {
  return prisma.notification.findMany({
    where: { recipientUserId: actor.id, readAt: onlyUnread ? null : undefined },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

export async function countUnread(actor: Actor) {
  return prisma.notification.count({ where: { recipientUserId: actor.id, readAt: null } });
}

export async function markRead(id: bigint, actor: Actor) {
  const notification = await prisma.notification.findUnique({ where: { id } });
  if (!notification || notification.recipientUserId !== actor.id) throw Errors.notFound();
  if (notification.readAt) return notification;
  return prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
}

export async function markAllRead(actor: Actor) {
  await prisma.notification.updateMany({
    where: { recipientUserId: actor.id, readAt: null },
    data: { readAt: new Date() },
  });
  return { marked: true };
}
