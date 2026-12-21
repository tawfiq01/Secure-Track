import { DatabaseAccountType, DatabasePrivilegeType } from "@prisma/client";
import { prisma } from "./prisma.js";

// BR-029/030/055: an Application Runtime account must not hold any
// object-creation privilege (CREATE TABLE/VIEW/PROCEDURE/TRIGGER/SEQUENCE/
// SYNONYM/USER/ANY). CREATE SESSION is excluded structurally — it is
// modeled as DatabasePrivilegeType.Session, not Create (see schema.prisma's
// comment on DatabasePrivilegeType), so no special case is needed here.
export function isObjectCreationPrivilege(privilegeType: DatabasePrivilegeType): boolean {
  return privilegeType === DatabasePrivilegeType.Create;
}

// FR-DB-008/BR-032: each account type's default object-creation policy
// (Section 14.15's table) — informational, for the UI and FR-DB-009's
// deviation flag. BR-029/031's hard block (below, and in
// databasePermissions.service.ts) is the rule with real teeth.
export const DEFAULT_OBJECT_CREATION_POLICY: Record<DatabaseAccountType, string> = {
  [DatabaseAccountType.ApplicationRuntime]: "Prohibited",
  [DatabaseAccountType.SchemaOwner]: "Allowed in own schema",
  [DatabaseAccountType.Deployment]: "Allowed during release windows",
  [DatabaseAccountType.Administrative]: "Allowed (named individuals, reviewed every cycle)",
  [DatabaseAccountType.ReportingReadOnly]: "Prohibited (SELECT only)",
  [DatabaseAccountType.Support]: "Prohibited (time-bound, SELECT on listed objects)",
};

// BR-030: role-to-role grants must not form a cycle, to any depth. Walks
// grantedRoleId edges forward from the role that would newly be granted
// (candidateGrantedRoleId); a cycle exists if that walk ever reaches back
// to holderRoleId, the role that would hold the new grant.
export async function wouldCreateCycle(holderRoleId: bigint, candidateGrantedRoleId: bigint): Promise<boolean> {
  if (holderRoleId === candidateGrantedRoleId) return true;

  const visited = new Set<string>([candidateGrantedRoleId.toString()]);
  let frontier = [candidateGrantedRoleId];
  while (frontier.length > 0) {
    const grants = await prisma.databaseRoleGrant.findMany({
      where: { holderRoleId: { in: frontier }, isArchived: false },
      select: { grantedRoleId: true },
    });
    const next: bigint[] = [];
    for (const grant of grants) {
      if (grant.grantedRoleId === holderRoleId) return true;
      const key = grant.grantedRoleId.toString();
      if (!visited.has(key)) {
        visited.add(key);
        next.push(grant.grantedRoleId);
      }
    }
    frontier = next;
  }
  return false;
}

// FR-DB-005: effective privilege resolution — direct privileges plus every
// privilege inherited through a role, to any depth, with the holding role
// (or "Direct") as the source. Lives in lib (not a module) so both
// actions.service.ts's AR-10 sweep and databasePermissions.service.ts's
// evaluateCompliance can share one definition without importing each other.
export interface EffectivePrivilege {
  privilegeType: DatabasePrivilegeType;
  objectType: string | null;
  objectName: string | null;
  source: string;
}

export async function resolveEffectivePrivileges(accountId: bigint): Promise<EffectivePrivilege[]> {
  const direct = await prisma.databasePrivilege.findMany({ where: { accountId, isArchived: false } });
  const result: EffectivePrivilege[] = direct.map((p) => ({
    privilegeType: p.privilegeType,
    objectType: p.objectType,
    objectName: p.objectName,
    source: "Direct",
  }));

  const grants = await prisma.databaseRoleGrant.findMany({ where: { accountId, isArchived: false }, include: { grantedRole: true } });
  const visited = new Set<string>();
  let frontier = grants.map((g) => g.grantedRole);

  while (frontier.length > 0) {
    const next: typeof frontier = [];
    for (const role of frontier) {
      const key = role.id.toString();
      if (visited.has(key)) continue;
      visited.add(key);

      const rolePrivileges = await prisma.databasePrivilege.findMany({ where: { roleId: role.id, isArchived: false } });
      for (const p of rolePrivileges) {
        result.push({ privilegeType: p.privilegeType, objectType: p.objectType, objectName: p.objectName, source: role.roleName });
      }

      const furtherGrants = await prisma.databaseRoleGrant.findMany({
        where: { holderRoleId: role.id, isArchived: false },
        include: { grantedRole: true },
      });
      for (const g of furtherGrants) next.push(g.grantedRole);
    }
    frontier = next;
  }

  return result;
}

export async function hasProhibitedPrivilege(accountId: bigint): Promise<boolean> {
  const effective = await resolveEffectivePrivileges(accountId);
  return effective.some((p) => isObjectCreationPrivilege(p.privilegeType));
}
