import { SettingValueType, type Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { isSuperAdmin } from "../../lib/productAccess.js";
import type { Actor } from "../../lib/actor.js";

const MODULE_CODE = "FR-CFG";

// Configuration -> Branding: not one of the SRS's own numbered requirements,
// a later business-requested addition. The logo/favicon are small enough,
// and this app stays one deployable unit (CN-01) with no blob store of its
// own, to just keep as a data: URL in system_settings (seeded since Step 1,
// unused anywhere until now) instead of writing to disk or adding a table.
const LOGO_KEY = "branding.logo";
const FAVICON_KEY = "branding.favicon";

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/svg+xml",
  "image/webp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

export interface BrandingAsset {
  dataUrl: string;
  mimeType: string;
  updatedAt: string;
}

interface StoredAsset {
  dataUrl: string;
  mimeType: string;
}

async function getAsset(key: string): Promise<BrandingAsset | null> {
  const row = await prisma.systemSetting.findFirst({ where: { settingKey: key, isArchived: false } });
  if (!row) return null;
  const value = row.settingValue as unknown as StoredAsset;
  return { dataUrl: value.dataUrl, mimeType: value.mimeType, updatedAt: (row.updatedAt ?? row.createdAt).toISOString() };
}

export async function getBranding(): Promise<{ logo: BrandingAsset | null; favicon: BrandingAsset | null }> {
  const [logo, favicon] = await Promise.all([getAsset(LOGO_KEY), getAsset(FAVICON_KEY)]);
  return { logo, favicon };
}

// Global, not product-scoped (there is no one product to resolve it to) —
// gated to a Super Administrator only, since it changes what every user sees
// everywhere, logged-in or not. Read access (getBranding above) stays fully
// open, including to an unauthenticated request: the Login page needs it too.
async function assertCanManageBranding(actor: Actor): Promise<void> {
  if (!(await isSuperAdmin(actor.id))) throw Errors.forbidden();
}

async function setAsset(
  key: string,
  label: string,
  file: { buffer: Buffer; mimeType: string },
  actor: Actor,
): Promise<BrandingAsset> {
  await assertCanManageBranding(actor);
  if (!ALLOWED_MIME_TYPES.has(file.mimeType)) {
    throw Errors.invalidValue("Only PNG, JPEG, SVG, WebP or ICO images are accepted");
  }

  const value: StoredAsset = {
    dataUrl: `data:${file.mimeType};base64,${file.buffer.toString("base64")}`,
    mimeType: file.mimeType,
  };

  return prisma.$transaction(async (tx) => {
    const existing = await tx.systemSetting.findUnique({ where: { settingKey: key } });
    const row = existing
      ? await tx.systemSetting.update({
          where: { id: existing.id },
          data: { settingValue: value as unknown as Prisma.InputJsonValue, isArchived: false, updatedBy: actor.id },
        })
      : await tx.systemSetting.create({
          data: {
            settingKey: key,
            settingValue: value as unknown as Prisma.InputJsonValue,
            valueType: SettingValueType.Json,
            description: label,
            createdBy: actor.id,
          },
        });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Update",
        recordType: "SystemSetting",
        recordId: row.id,
        newValue: { settingKey: key, mimeType: file.mimeType },
      },
      tx,
    );

    return { dataUrl: value.dataUrl, mimeType: value.mimeType, updatedAt: (row.updatedAt ?? row.createdAt).toISOString() };
  });
}

// Soft-archive the row (BR-042) rather than deleting it — re-uploading later
// just un-archives the same settingKey row (setAsset above), so the row's
// own history of past branding changes survives in the audit log either way.
async function clearAsset(key: string, actor: Actor): Promise<void> {
  await assertCanManageBranding(actor);
  const existing = await prisma.systemSetting.findFirst({ where: { settingKey: key, isArchived: false } });
  if (!existing) return;

  await prisma.$transaction(async (tx) => {
    await tx.systemSetting.update({ where: { id: existing.id }, data: { isArchived: true, updatedBy: actor.id } });
    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Archive",
        recordType: "SystemSetting",
        recordId: existing.id,
        previousValue: { settingKey: key },
      },
      tx,
    );
  });
}

export const setLogo = (file: { buffer: Buffer; mimeType: string }, actor: Actor) =>
  setAsset(LOGO_KEY, "Branding: sidebar/login logo image (data URL)", file, actor);
export const setFavicon = (file: { buffer: Buffer; mimeType: string }, actor: Actor) =>
  setAsset(FAVICON_KEY, "Branding: browser favicon image (data URL)", file, actor);
export const clearLogo = (actor: Actor) => clearAsset(LOGO_KEY, actor);
export const clearFavicon = (actor: Actor) => clearAsset(FAVICON_KEY, actor);
