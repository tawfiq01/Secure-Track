import { UserStatus } from "@prisma/client";
import { prisma } from "./prisma.js";
import { Errors } from "./errors.js";

// Assigning a vulnerability/instance owner, or a remediation assignee, should
// fail cleanly (ST-2203) if the target user doesn't exist or isn't active —
// not fall through to a raw FK-violation 500. Step 4's assignRemediation
// predates this helper and still relies on the DB constraint alone; that's a
// known pre-existing gap, not something this step widens.
export async function assertActiveUser(userId: bigint): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.isArchived) throw Errors.invalidValue("That user does not exist");
  if (user.status !== UserStatus.Active) throw Errors.invalidValue("That user is not active");
}
