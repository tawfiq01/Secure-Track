import { prisma } from "./prisma.js";
import { Errors } from "./errors.js";
import type { Actor } from "./actor.js";

const SUPER_ADMIN_ROLE_CODE = "SUPER_ADMIN";

// BR-040 (partial, by business request): a product's own write surface —
// its applications, versions, technology/dependency stack, vulnerabilities,
// remediation, releases, deployment/verification/risk-acceptance on its
// instances, daily status, VAPT tests and client findings — is restricted to
// that product's own security owner (Product.ownerUserId) or a Super
// Administrator (the existing seeded Role.code = 'SUPER_ADMIN', mapped via
// UserRole/Configuration -> Roles, same as everywhere else in the app).
// Read access is unchanged (requireAuth only) — this only gates writes.
// Database permissions' instance/account/role/privilege writes (FR-DB) were
// added to this same gate later, by a further business request — see
// assertDatabaseInstanceAccess below. Integrations, actions, dashboard/
// reports and all global master data (technology catalog, lookups, users,
// roles, clients) stay open to any authenticated user, same as before —
// full BR-040 across those too is still out of scope here.
export async function isSuperAdmin(userId: bigint): Promise<boolean> {
  const membership = await prisma.userRole.findFirst({
    where: { userId, isArchived: false, role: { code: SUPER_ADMIN_ROLE_CODE, isArchived: false } },
  });
  return Boolean(membership);
}

// Pure check against an already-resolved owner id — use when the caller
// already has it (e.g. from its own notFound-check query), to avoid a
// second round trip.
export async function assertOwnerOrAdmin(ownerUserId: bigint | null | undefined, actor: Actor): Promise<void> {
  if (ownerUserId !== null && ownerUserId !== undefined && ownerUserId === actor.id) return;
  if (await isSuperAdmin(actor.id)) return;
  throw Errors.forbidden();
}

export async function assertProductAccess(productId: bigint, actor: Actor): Promise<void> {
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { ownerUserId: true } });
  if (!product) throw Errors.notFound();
  await assertOwnerOrAdmin(product.ownerUserId, actor);
}

export async function assertApplicationAccess(applicationId: bigint, actor: Actor): Promise<void> {
  const application = await prisma.application.findUnique({ where: { id: applicationId }, select: { productId: true } });
  if (!application) throw Errors.notFound();
  await assertProductAccess(application.productId, actor);
}

// For anything keyed off a ClientInstallation (an instance's deployment/
// verification/risk-acceptance/daily-status actions): gated by the
// installation's own product, which — per a technology-version match that
// spans products — is not always the same product as the vulnerability
// master record's own productId.
export async function assertInstallationAccess(installationId: bigint, actor: Actor): Promise<void> {
  const installation = await prisma.clientInstallation.findUnique({ where: { id: installationId }, select: { productId: true } });
  if (!installation) throw Errors.notFound();
  await assertProductAccess(installation.productId, actor);
}

// For the Database Permissions register (FR-DB): DatabaseInstance carries
// its own productId column directly (no Application join needed), so this
// resolves straight to assertProductAccess, same shape as
// assertInstallationAccess above.
export async function assertDatabaseInstanceAccess(instanceId: bigint, actor: Actor): Promise<void> {
  const instance = await prisma.databaseInstance.findUnique({ where: { id: instanceId }, select: { productId: true } });
  if (!instance) throw Errors.notFound();
  await assertProductAccess(instance.productId, actor);
}
