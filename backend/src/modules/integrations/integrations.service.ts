import {
  ActionPriority,
  ActionTriggerRule,
  BusinessCriticality,
  DataClassification,
  DataExchangeDirection,
  EncryptionStatus,
  IntegrationRiskLevel,
  IntegrationType,
  SecurityAssessmentStatus,
  VendorSupportStatus,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";
import { nextCode } from "../../lib/codeSequence.js";
import { assertNoSecret } from "../../lib/secrets.js";
import type { Actor } from "../../lib/actor.js";
import * as actionsService from "../actions/actions.service.js";

type Executor = PrismaClient | Prisma.TransactionClient;

const MODULE_CODE = "FR-INT";

// BR-035: point-based risk score, banded into a risk level. knownVulnerabilities
// is a free-text field (no structured link to Vulnerability exists on this
// table), so "an open Critical/High vulnerability is linked" is approximated
// as "a known vulnerability has been recorded against this integration" —
// the closest this schema can represent without a real link.
function computeRisk(integration: {
  sensitiveDataInvolved: boolean;
  encryptionStatus: EncryptionStatus;
  securityAssessmentStatus: SecurityAssessmentStatus;
  vendorSupportStatus: VendorSupportStatus;
  certificateExpiryDate: Date | null;
  knownVulnerabilities: string | null | undefined;
  dependencyCriticality: BusinessCriticality;
}): { riskPoints: number; riskLevel: IntegrationRiskLevel } {
  let points = 0;
  if (integration.sensitiveDataInvolved) points += 3;
  if (integration.encryptionStatus !== EncryptionStatus.Enabled) points += 3;
  if (
    integration.securityAssessmentStatus === SecurityAssessmentStatus.NotDone ||
    integration.securityAssessmentStatus === SecurityAssessmentStatus.Overdue
  ) {
    points += 2;
  }
  if (integration.vendorSupportStatus === VendorSupportStatus.Unsupported) points += 2;

  if (integration.certificateExpiryDate) {
    const today = new Date();
    const daysLeft = Math.ceil((integration.certificateExpiryDate.getTime() - today.getTime()) / 86_400_000);
    if (daysLeft < 0) points += 3;
    else if (daysLeft <= 30) points += 1;
  }

  if (integration.knownVulnerabilities?.trim()) points += 3;
  if (
    integration.dependencyCriticality === BusinessCriticality.Critical ||
    integration.dependencyCriticality === BusinessCriticality.High
  ) {
    points += 1;
  }

  let riskLevel: IntegrationRiskLevel;
  if (points >= 10) riskLevel = IntegrationRiskLevel.Critical;
  else if (points >= 7) riskLevel = IntegrationRiskLevel.High;
  else if (points >= 4) riskLevel = IntegrationRiskLevel.Medium;
  else riskLevel = IntegrationRiskLevel.Low;

  return { riskPoints: points, riskLevel };
}

function validateNoSecrets(input: {
  authenticationMethod?: string;
  knownVulnerabilities?: string;
  credentialReference?: string;
  remarks?: string;
}) {
  assertNoSecret(input.authenticationMethod, "authenticationMethod");
  assertNoSecret(input.knownVulnerabilities, "knownVulnerabilities");
  assertNoSecret(input.credentialReference, "credentialReference");
  assertNoSecret(input.remarks, "remarks");
}

// After the risk recompute, wire straight to AR-08/AR-11/AR-14 so a user
// sees the action without waiting for the next /actions/recompute sweep
// (which also covers these rules for every integration, as a safety net).
async function syncActions(integration: {
  id: bigint;
  integrationCode: string;
  productId: bigint;
  technicalOwnerId: bigint | null;
  businessOwnerId: bigint | null;
  securityAssessmentStatus: SecurityAssessmentStatus;
  certificateExpiryDate: Date | null;
  riskLevel: IntegrationRiskLevel;
}) {
  const owner = integration.technicalOwnerId ?? integration.businessOwnerId;
  if (!owner) return;

  if (integration.securityAssessmentStatus === SecurityAssessmentStatus.Overdue) {
    await actionsService.createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar08,
      actionTitle: `Security assessment overdue for integration ${integration.integrationCode}`,
      relatedModule: "FR-INT",
      relatedRecordType: "ThirdPartyIntegration",
      relatedRecordId: integration.id,
      productId: integration.productId,
      priority: ActionPriority.P2,
      responsiblePersonId: owner,
    });
  } else {
    await actionsService.autoResolveAutomatic(ActionTriggerRule.Ar08, "ThirdPartyIntegration", integration.id);
  }

  if (integration.certificateExpiryDate) {
    const daysLeft = Math.ceil((integration.certificateExpiryDate.getTime() - Date.now()) / 86_400_000);
    if (daysLeft <= 30) {
      await actionsService.createAutomaticAction({
        triggerRule: ActionTriggerRule.Ar11,
        actionTitle: `Certificate for integration ${integration.integrationCode} expires in ${daysLeft} day(s)`,
        relatedModule: "FR-INT",
        relatedRecordType: "ThirdPartyIntegration",
        relatedRecordId: integration.id,
        productId: integration.productId,
        priority: daysLeft <= 7 ? ActionPriority.P1 : ActionPriority.P3,
        responsiblePersonId: owner,
      });
    } else {
      await actionsService.autoResolveAutomatic(ActionTriggerRule.Ar11, "ThirdPartyIntegration", integration.id);
    }
  }

  if (integration.riskLevel === IntegrationRiskLevel.High || integration.riskLevel === IntegrationRiskLevel.Critical) {
    await actionsService.createAutomaticAction({
      triggerRule: ActionTriggerRule.Ar14,
      actionTitle: `${integration.riskLevel} risk third-party integration ${integration.integrationCode}`,
      relatedModule: "FR-INT",
      relatedRecordType: "ThirdPartyIntegration",
      relatedRecordId: integration.id,
      productId: integration.productId,
      priority: ActionPriority.P2,
      responsiblePersonId: owner,
    });
  } else {
    await actionsService.autoResolveAutomatic(ActionTriggerRule.Ar14, "ThirdPartyIntegration", integration.id);
  }
}

// ---------------------------------------------------------------------------
// FR-INT-001: register a third-party integration.
// ---------------------------------------------------------------------------
export interface RegisterIntegrationInput {
  integrationName: string;
  providerName: string;
  integrationType: IntegrationType;
  productId: string;
  applicationId?: string;
  apiServiceVersion?: string;
  authenticationMethod?: string;
  dataClassification?: DataClassification;
  dataExchangeDirection?: DataExchangeDirection;
  sensitiveDataInvolved?: boolean;
  encryptionStatus?: EncryptionStatus;
  certificateExpiryDate?: string;
  vendorSupportStatus?: VendorSupportStatus;
  securityAssessmentStatus?: SecurityAssessmentStatus;
  lastSecurityReviewDate?: string;
  knownVulnerabilities?: string;
  businessOwnerId?: string;
  technicalOwnerId?: string;
  dependencyCriticality?: BusinessCriticality;
  alternativeProvider?: string;
  credentialReference?: string;
  remarks?: string;
  clientIds?: string[];
}

export async function registerIntegration(input: RegisterIntegrationInput, actor: Actor) {
  validateNoSecrets(input);

  const product = await prisma.product.findUnique({ where: { id: BigInt(input.productId) } });
  if (!product || product.isArchived) throw Errors.notFound();

  let applicationId: bigint | undefined;
  if (input.applicationId) {
    const application = await prisma.application.findUnique({ where: { id: BigInt(input.applicationId) } });
    if (!application || application.isArchived) throw Errors.notFound();
    applicationId = application.id;
  }

  const risk = computeRisk({
    sensitiveDataInvolved: input.sensitiveDataInvolved ?? false,
    encryptionStatus: input.encryptionStatus ?? EncryptionStatus.Unknown,
    securityAssessmentStatus: input.securityAssessmentStatus ?? SecurityAssessmentStatus.NotDone,
    vendorSupportStatus: input.vendorSupportStatus ?? VendorSupportStatus.Unknown,
    certificateExpiryDate: input.certificateExpiryDate ? new Date(input.certificateExpiryDate) : null,
    knownVulnerabilities: input.knownVulnerabilities,
    dependencyCriticality: input.dependencyCriticality ?? BusinessCriticality.Medium,
  });

  const integration = await prisma.$transaction(async (tx) => {
    const integrationCode = await nextCode(tx, "INT");
    const created = await tx.thirdPartyIntegration.create({
      data: {
        integrationCode,
        integrationName: input.integrationName.trim(),
        providerName: input.providerName.trim(),
        integrationType: input.integrationType,
        productId: product.id,
        applicationId,
        apiServiceVersion: input.apiServiceVersion?.trim() || undefined,
        authenticationMethod: input.authenticationMethod?.trim() || undefined,
        dataClassification: input.dataClassification ?? DataClassification.Confidential,
        dataExchangeDirection: input.dataExchangeDirection,
        sensitiveDataInvolved: input.sensitiveDataInvolved ?? false,
        encryptionStatus: input.encryptionStatus ?? EncryptionStatus.Unknown,
        certificateExpiryDate: input.certificateExpiryDate ? new Date(input.certificateExpiryDate) : undefined,
        vendorSupportStatus: input.vendorSupportStatus ?? VendorSupportStatus.Unknown,
        securityAssessmentStatus: input.securityAssessmentStatus ?? SecurityAssessmentStatus.NotDone,
        lastSecurityReviewDate: input.lastSecurityReviewDate ? new Date(input.lastSecurityReviewDate) : undefined,
        knownVulnerabilities: input.knownVulnerabilities?.trim() || undefined,
        businessOwnerId: input.businessOwnerId ? BigInt(input.businessOwnerId) : undefined,
        technicalOwnerId: input.technicalOwnerId ? BigInt(input.technicalOwnerId) : undefined,
        dependencyCriticality: input.dependencyCriticality ?? BusinessCriticality.Medium,
        alternativeProvider: input.alternativeProvider?.trim() || undefined,
        credentialReference: input.credentialReference?.trim() || undefined,
        remarks: input.remarks?.trim() || undefined,
        riskPoints: risk.riskPoints,
        riskLevel: risk.riskLevel,
        createdBy: actor.id,
      },
    });

    if (input.clientIds?.length) {
      for (const clientId of input.clientIds) {
        await tx.integrationClient.create({
          data: { integrationId: created.id, clientId: BigInt(clientId), createdBy: actor.id },
        });
      }
    }

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Create",
        recordType: "ThirdPartyIntegration",
        recordId: created.id,
        newValue: { integrationCode, integrationType: created.integrationType, riskLevel: created.riskLevel },
      },
      tx,
    );

    return created;
  });

  await syncActions(integration);
  return integration;
}

// ---------------------------------------------------------------------------
// FR-INT-002: link/unlink a client (M:N).
// ---------------------------------------------------------------------------
export async function linkClient(integrationId: bigint, clientId: bigint, actor: Actor) {
  const integration = await prisma.thirdPartyIntegration.findUnique({ where: { id: integrationId } });
  if (!integration || integration.isArchived) throw Errors.notFound();
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client || client.isArchived) throw Errors.notFound();

  const existing = await prisma.integrationClient.findUnique({
    where: { integrationId_clientId: { integrationId, clientId } },
  });
  if (existing && !existing.isArchived) throw Errors.duplicate("This client link");

  if (existing) {
    return prisma.integrationClient.update({ where: { id: existing.id }, data: { isArchived: false, updatedBy: actor.id } });
  }
  return prisma.integrationClient.create({ data: { integrationId, clientId, createdBy: actor.id } });
}

export async function unlinkClient(integrationId: bigint, clientId: bigint, actor: Actor) {
  const link = await prisma.integrationClient.findUnique({
    where: { integrationId_clientId: { integrationId, clientId } },
  });
  if (!link || link.isArchived) throw Errors.notFound();
  return prisma.integrationClient.update({ where: { id: link.id }, data: { isArchived: true, updatedBy: actor.id } });
}

// ---------------------------------------------------------------------------
// FR-INT-004/005/006: update the tracked fields and recompute risk (BR-035).
// ---------------------------------------------------------------------------
export interface UpdateIntegrationInput {
  apiServiceVersion?: string;
  authenticationMethod?: string;
  encryptionStatus?: EncryptionStatus;
  certificateExpiryDate?: string | null;
  vendorSupportStatus?: VendorSupportStatus;
  securityAssessmentStatus?: SecurityAssessmentStatus;
  lastSecurityReviewDate?: string | null;
  knownVulnerabilities?: string;
  dependencyCriticality?: BusinessCriticality;
  alternativeProvider?: string;
  credentialReference?: string;
  remarks?: string;
  businessOwnerId?: string;
  technicalOwnerId?: string;
}

export async function updateIntegration(id: bigint, input: UpdateIntegrationInput, actor: Actor) {
  validateNoSecrets(input);
  const current = await prisma.thirdPartyIntegration.findUnique({ where: { id } });
  if (!current || current.isArchived) throw Errors.notFound();

  const merged = {
    sensitiveDataInvolved: current.sensitiveDataInvolved,
    encryptionStatus: input.encryptionStatus ?? current.encryptionStatus,
    securityAssessmentStatus: input.securityAssessmentStatus ?? current.securityAssessmentStatus,
    vendorSupportStatus: input.vendorSupportStatus ?? current.vendorSupportStatus,
    certificateExpiryDate:
      input.certificateExpiryDate !== undefined
        ? input.certificateExpiryDate
          ? new Date(input.certificateExpiryDate)
          : null
        : current.certificateExpiryDate,
    knownVulnerabilities: input.knownVulnerabilities ?? current.knownVulnerabilities,
    dependencyCriticality: input.dependencyCriticality ?? current.dependencyCriticality,
  };
  const risk = computeRisk(merged);

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.thirdPartyIntegration.update({
      where: { id },
      data: {
        apiServiceVersion: input.apiServiceVersion?.trim(),
        authenticationMethod: input.authenticationMethod?.trim(),
        encryptionStatus: input.encryptionStatus,
        certificateExpiryDate: merged.certificateExpiryDate ?? undefined,
        vendorSupportStatus: input.vendorSupportStatus,
        securityAssessmentStatus: input.securityAssessmentStatus,
        lastSecurityReviewDate:
          input.lastSecurityReviewDate !== undefined
            ? input.lastSecurityReviewDate
              ? new Date(input.lastSecurityReviewDate)
              : null
            : undefined,
        knownVulnerabilities: input.knownVulnerabilities?.trim(),
        dependencyCriticality: input.dependencyCriticality,
        alternativeProvider: input.alternativeProvider?.trim(),
        credentialReference: input.credentialReference?.trim(),
        remarks: input.remarks?.trim(),
        businessOwnerId: input.businessOwnerId ? BigInt(input.businessOwnerId) : undefined,
        technicalOwnerId: input.technicalOwnerId ? BigInt(input.technicalOwnerId) : undefined,
        riskPoints: risk.riskPoints,
        riskLevel: risk.riskLevel,
        updatedBy: actor.id,
      },
    });

    await writeAuditLog(
      {
        userId: actor.id,
        userName: actor.username,
        moduleCode: MODULE_CODE,
        action: "Update",
        recordType: "ThirdPartyIntegration",
        recordId: id,
        previousValue: { riskLevel: current.riskLevel, riskPoints: current.riskPoints },
        newValue: { riskLevel: result.riskLevel, riskPoints: result.riskPoints },
      },
      tx,
    );

    return result;
  });

  await syncActions(updated);
  return updated;
}

// ---------------------------------------------------------------------------
// FR-INT-007: inventory list/filter, and the certificate-expiry view
// (feeds Step 9's dashboard card C22).
// ---------------------------------------------------------------------------
export interface ListIntegrationsFilter {
  productId?: string;
  clientId?: string;
  integrationType?: IntegrationType;
  riskLevel?: IntegrationRiskLevel;
}

export function listIntegrations(filter: ListIntegrationsFilter) {
  return prisma.thirdPartyIntegration.findMany({
    where: {
      isArchived: false,
      productId: filter.productId ? BigInt(filter.productId) : undefined,
      integrationType: filter.integrationType,
      riskLevel: filter.riskLevel,
      clients: filter.clientId ? { some: { clientId: BigInt(filter.clientId), isArchived: false } } : undefined,
    },
    include: {
      product: { select: { id: true, name: true } },
      application: { select: { id: true, name: true } },
      clients: { where: { isArchived: false }, include: { client: { select: { id: true, name: true } } } },
    },
    orderBy: [{ riskLevel: "desc" }, { integrationCode: "asc" }],
  });
}

export async function getIntegration(id: bigint) {
  const integration = await prisma.thirdPartyIntegration.findUnique({
    where: { id },
    include: {
      product: true,
      application: true,
      businessOwner: { select: { id: true, username: true, displayName: true } },
      technicalOwner: { select: { id: true, username: true, displayName: true } },
      clients: { where: { isArchived: false }, include: { client: { select: { id: true, name: true } } } },
    },
  });
  if (!integration || integration.isArchived) throw Errors.notFound();
  return integration;
}

export function listExpiringCertificates(withinDays = 30) {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() + withinDays);
  return prisma.thirdPartyIntegration.findMany({
    where: { isArchived: false, certificateExpiryDate: { not: null, lt: cutoff } },
    include: { product: { select: { id: true, name: true } } },
    orderBy: { certificateExpiryDate: "asc" },
  });
}
