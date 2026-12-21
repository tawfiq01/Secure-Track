-- CreateEnum
CREATE TYPE "IntegrationType" AS ENUM ('PaymentGateway', 'SmsGateway', 'EmailService', 'BankingApi', 'GovernmentApi', 'NidVerificationService', 'BiometricService', 'ExternalAuthenticationService', 'CloudService', 'ThirdPartySdk', 'ErpIntegration', 'ExternalDatabase');

-- CreateEnum
CREATE TYPE "DataExchangeDirection" AS ENUM ('Inbound', 'Outbound', 'Bidirectional');

-- CreateEnum
CREATE TYPE "EncryptionStatus" AS ENUM ('Enabled', 'NotEnabled', 'Unknown');

-- CreateEnum
CREATE TYPE "SecurityAssessmentStatus" AS ENUM ('NotDone', 'InProgress', 'Done', 'Overdue');

-- CreateEnum
CREATE TYPE "VendorSupportStatus" AS ENUM ('Supported', 'Unsupported', 'Unknown');

-- CreateEnum
CREATE TYPE "IntegrationRiskLevel" AS ENUM ('Low', 'Medium', 'High', 'Critical');

-- CreateEnum
CREATE TYPE "DatabaseType" AS ENUM ('Oracle', 'PostgreSql', 'MySql', 'SqlServer', 'MongoDb', 'Other');

-- CreateEnum
CREATE TYPE "DatabaseAccountType" AS ENUM ('ApplicationRuntime', 'SchemaOwner', 'Deployment', 'Administrative', 'ReportingReadOnly', 'Support');

-- CreateEnum
CREATE TYPE "DatabaseAccountStatus" AS ENUM ('Active', 'Disabled', 'Decommissioned');

-- CreateEnum
CREATE TYPE "PasswordPolicyStatus" AS ENUM ('Compliant', 'NonCompliant', 'Unknown');

-- CreateEnum
CREATE TYPE "DatabaseComplianceStatus" AS ENUM ('NotEvaluated', 'Compliant', 'Violation', 'Exception');

-- CreateEnum
CREATE TYPE "DatabasePrivilegeType" AS ENUM ('Select', 'Insert', 'Update', 'Delete', 'Execute', 'Create', 'Alter', 'Drop', 'Grant', 'Session', 'AdministrativeRole');

-- CreateEnum
CREATE TYPE "ActionPriority" AS ENUM ('P1', 'P2', 'P3', 'P4');

-- CreateEnum
CREATE TYPE "ActionStatus" AS ENUM ('Open', 'InProgress', 'Blocked', 'Completed', 'Cancelled', 'AutoResolved');

-- CreateEnum
CREATE TYPE "ActionTriggerRule" AS ENUM ('Manual', 'Ar01', 'Ar02', 'Ar03', 'Ar04', 'Ar06', 'Ar07', 'Ar08', 'Ar09', 'Ar10', 'Ar11', 'Ar12', 'Ar13', 'Ar14');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('Assignment', 'Deadline', 'Overdue', 'Approval', 'Finding', 'Other');

-- AlterEnum
ALTER TYPE "StatusHistoryEntityType" ADD VALUE 'Action';

-- CreateTable
CREATE TABLE "third_party_integrations" (
    "id" BIGSERIAL NOT NULL,
    "integration_code" VARCHAR(20) NOT NULL,
    "integration_name" VARCHAR(150) NOT NULL,
    "provider_name" VARCHAR(150) NOT NULL,
    "integration_type" "IntegrationType" NOT NULL,
    "product_id" BIGINT NOT NULL,
    "application_id" BIGINT,
    "api_service_version" VARCHAR(40),
    "authentication_method" VARCHAR(60),
    "data_classification" "DataClassification" NOT NULL DEFAULT 'Confidential',
    "data_exchange_direction" "DataExchangeDirection",
    "sensitive_data_involved" BOOLEAN NOT NULL DEFAULT false,
    "encryption_status" "EncryptionStatus" NOT NULL DEFAULT 'Unknown',
    "certificate_expiry_date" DATE,
    "vendor_support_status" "VendorSupportStatus" NOT NULL DEFAULT 'Unknown',
    "security_assessment_status" "SecurityAssessmentStatus" NOT NULL DEFAULT 'NotDone',
    "last_security_review_date" DATE,
    "known_vulnerabilities" TEXT,
    "business_owner_id" BIGINT,
    "technical_owner_id" BIGINT,
    "dependency_criticality" "BusinessCriticality" NOT NULL DEFAULT 'Medium',
    "alternative_provider" VARCHAR(150),
    "credential_reference" VARCHAR(255),
    "remarks" TEXT,
    "risk_points" INTEGER NOT NULL DEFAULT 0,
    "risk_level" "IntegrationRiskLevel" NOT NULL DEFAULT 'Low',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "third_party_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_clients" (
    "id" BIGSERIAL NOT NULL,
    "integration_id" BIGINT NOT NULL,
    "client_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "integration_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_instances" (
    "id" BIGSERIAL NOT NULL,
    "client_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "application_id" BIGINT NOT NULL,
    "environment_id" BIGINT NOT NULL,
    "database_type" "DatabaseType" NOT NULL,
    "database_version" VARCHAR(40),
    "instance_reference" VARCHAR(120) NOT NULL,
    "schema_name" VARCHAR(120),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "database_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_accounts" (
    "id" BIGSERIAL NOT NULL,
    "instance_id" BIGINT NOT NULL,
    "database_username" VARCHAR(120) NOT NULL,
    "account_type" "DatabaseAccountType" NOT NULL,
    "owner_user_id" BIGINT,
    "purpose" VARCHAR(500),
    "account_status" "DatabaseAccountStatus" NOT NULL DEFAULT 'Active',
    "password_policy_status" "PasswordPolicyStatus" NOT NULL DEFAULT 'Unknown',
    "compliance_status" "DatabaseComplianceStatus" NOT NULL DEFAULT 'NotEvaluated',
    "last_review_date" DATE,
    "next_review_date" DATE,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "database_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_roles" (
    "id" BIGSERIAL NOT NULL,
    "instance_id" BIGINT NOT NULL,
    "role_name" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "database_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_role_grants" (
    "id" BIGSERIAL NOT NULL,
    "account_id" BIGINT,
    "holder_role_id" BIGINT,
    "granted_role_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "database_role_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_privileges" (
    "id" BIGSERIAL NOT NULL,
    "account_id" BIGINT,
    "role_id" BIGINT,
    "privilege_type" "DatabasePrivilegeType" NOT NULL,
    "object_type" VARCHAR(40),
    "object_name" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "database_privileges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "database_permission_reviews" (
    "id" BIGSERIAL NOT NULL,
    "account_id" BIGINT NOT NULL,
    "reviewer_id" BIGINT NOT NULL,
    "review_date" DATE NOT NULL,
    "findings" TEXT,
    "next_review_date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,

    CONSTRAINT "database_permission_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actions" (
    "id" BIGSERIAL NOT NULL,
    "action_code" VARCHAR(20) NOT NULL,
    "action_title" VARCHAR(250) NOT NULL,
    "related_module" VARCHAR(40) NOT NULL,
    "related_record_type" VARCHAR(40) NOT NULL,
    "related_record_id" BIGINT NOT NULL,
    "client_id" BIGINT,
    "product_id" BIGINT,
    "trigger_rule" "ActionTriggerRule" NOT NULL DEFAULT 'Manual',
    "priority" "ActionPriority" NOT NULL,
    "description" TEXT,
    "responsible_person_id" BIGINT NOT NULL,
    "assigned_by_id" BIGINT,
    "due_date" DATE NOT NULL,
    "status" "ActionStatus" NOT NULL DEFAULT 'Open',
    "progress_percentage" SMALLINT NOT NULL DEFAULT 0,
    "completion_evidence" VARCHAR(500),
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" BIGSERIAL NOT NULL,
    "recipient_user_id" BIGINT NOT NULL,
    "notification_type" "NotificationType" NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "related_record_type" VARCHAR(40),
    "related_record_id" BIGINT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "third_party_integrations_integration_code_key" ON "third_party_integrations"("integration_code");

-- CreateIndex
CREATE INDEX "third_party_integrations_product_id_idx" ON "third_party_integrations"("product_id");

-- CreateIndex
CREATE INDEX "third_party_integrations_risk_level_idx" ON "third_party_integrations"("risk_level");

-- CreateIndex
CREATE INDEX "third_party_integrations_certificate_expiry_date_idx" ON "third_party_integrations"("certificate_expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "integration_clients_integration_id_client_id_key" ON "integration_clients"("integration_id", "client_id");

-- CreateIndex
CREATE UNIQUE INDEX "database_instances_instance_reference_key" ON "database_instances"("instance_reference");

-- CreateIndex
CREATE INDEX "database_instances_client_id_idx" ON "database_instances"("client_id");

-- CreateIndex
CREATE INDEX "database_instances_product_id_idx" ON "database_instances"("product_id");

-- CreateIndex
CREATE INDEX "database_accounts_account_type_idx" ON "database_accounts"("account_type");

-- CreateIndex
CREATE INDEX "database_accounts_compliance_status_idx" ON "database_accounts"("compliance_status");

-- CreateIndex
CREATE UNIQUE INDEX "database_accounts_instance_id_database_username_key" ON "database_accounts"("instance_id", "database_username");

-- CreateIndex
CREATE UNIQUE INDEX "database_roles_instance_id_role_name_key" ON "database_roles"("instance_id", "role_name");

-- CreateIndex
CREATE INDEX "database_role_grants_granted_role_id_idx" ON "database_role_grants"("granted_role_id");

-- CreateIndex
CREATE UNIQUE INDEX "database_role_grants_account_id_granted_role_id_key" ON "database_role_grants"("account_id", "granted_role_id");

-- CreateIndex
CREATE UNIQUE INDEX "database_role_grants_holder_role_id_granted_role_id_key" ON "database_role_grants"("holder_role_id", "granted_role_id");

-- CreateIndex
CREATE INDEX "database_privileges_account_id_idx" ON "database_privileges"("account_id");

-- CreateIndex
CREATE INDEX "database_privileges_role_id_idx" ON "database_privileges"("role_id");

-- CreateIndex
CREATE INDEX "database_privileges_privilege_type_idx" ON "database_privileges"("privilege_type");

-- CreateIndex
CREATE INDEX "database_permission_reviews_account_id_idx" ON "database_permission_reviews"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "actions_action_code_key" ON "actions"("action_code");

-- CreateIndex
CREATE INDEX "actions_trigger_rule_related_record_type_related_record_id_idx" ON "actions"("trigger_rule", "related_record_type", "related_record_id");

-- CreateIndex
CREATE INDEX "actions_status_priority_idx" ON "actions"("status", "priority");

-- CreateIndex
CREATE INDEX "actions_responsible_person_id_idx" ON "actions"("responsible_person_id");

-- CreateIndex
CREATE INDEX "actions_due_date_idx" ON "actions"("due_date");

-- CreateIndex
CREATE INDEX "notifications_recipient_user_id_read_at_idx" ON "notifications"("recipient_user_id", "read_at");

-- AddForeignKey
ALTER TABLE "third_party_integrations" ADD CONSTRAINT "third_party_integrations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "third_party_integrations" ADD CONSTRAINT "third_party_integrations_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "third_party_integrations" ADD CONSTRAINT "third_party_integrations_business_owner_id_fkey" FOREIGN KEY ("business_owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "third_party_integrations" ADD CONSTRAINT "third_party_integrations_technical_owner_id_fkey" FOREIGN KEY ("technical_owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_clients" ADD CONSTRAINT "integration_clients_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "third_party_integrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_clients" ADD CONSTRAINT "integration_clients_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_instances" ADD CONSTRAINT "database_instances_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_instances" ADD CONSTRAINT "database_instances_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_instances" ADD CONSTRAINT "database_instances_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_instances" ADD CONSTRAINT "database_instances_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_accounts" ADD CONSTRAINT "database_accounts_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "database_instances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_accounts" ADD CONSTRAINT "database_accounts_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_roles" ADD CONSTRAINT "database_roles_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "database_instances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_role_grants" ADD CONSTRAINT "database_role_grants_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "database_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_role_grants" ADD CONSTRAINT "database_role_grants_holder_role_id_fkey" FOREIGN KEY ("holder_role_id") REFERENCES "database_roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_role_grants" ADD CONSTRAINT "database_role_grants_granted_role_id_fkey" FOREIGN KEY ("granted_role_id") REFERENCES "database_roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_privileges" ADD CONSTRAINT "database_privileges_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "database_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_privileges" ADD CONSTRAINT "database_privileges_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "database_roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_permission_reviews" ADD CONSTRAINT "database_permission_reviews_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "database_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "database_permission_reviews" ADD CONSTRAINT "database_permission_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_responsible_person_id_fkey" FOREIGN KEY ("responsible_person_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actions" ADD CONSTRAINT "actions_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
