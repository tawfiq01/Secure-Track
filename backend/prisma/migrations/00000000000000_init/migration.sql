-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('Active', 'Inactive', 'Locked', 'Pending');

-- CreateEnum
CREATE TYPE "ScopeType" AS ENUM ('Product', 'Client', 'Application', 'Environment');

-- CreateEnum
CREATE TYPE "ScopeAccessMode" AS ENUM ('ReadOnly', 'ReadWrite');

-- CreateEnum
CREATE TYPE "SettingValueType" AS ENUM ('Integer', 'Decimal', 'Boolean', 'Text', 'Json');

-- CreateEnum
CREATE TYPE "SlaSeverity" AS ENUM ('Critical', 'High', 'Medium', 'Low');

-- CreateEnum
CREATE TYPE "EnvironmentType" AS ENUM ('Production', 'NonProduction');

-- CreateEnum
CREATE TYPE "ImportMode" AS ENUM ('ValidRowsOnly', 'AllOrNothing');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('Uploaded', 'Validating', 'Preview', 'Running', 'Completed', 'CompletedWithErrors', 'Rejected', 'Failed');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('Create', 'Update', 'Archive', 'StatusChange', 'Login', 'LoginFailed', 'Logout', 'Export', 'Import', 'PermissionChange', 'Approve', 'Reject');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('Active', 'Maintenance', 'EndOfLife', 'Retired');

-- CreateEnum
CREATE TYPE "BusinessCriticality" AS ENUM ('Critical', 'High', 'Medium', 'Low');

-- CreateEnum
CREATE TYPE "DataClassification" AS ENUM ('Public', 'Internal', 'Confidential', 'Restricted');

-- CreateEnum
CREATE TYPE "ApplicationType" AS ENUM ('Web', 'Mobile', 'Desktop', 'Api', 'Batch', 'DatabaseComponent', 'Other');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('Active', 'Maintenance', 'Retired');

-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('Supported', 'Maintenance', 'Deprecated', 'EndOfSupport');

-- CreateEnum
CREATE TYPE "ClientStatus" AS ENUM ('Onboarding', 'Active', 'Inactive');

-- CreateEnum
CREATE TYPE "ClientProductSupportStatus" AS ENUM ('Active', 'Suspended', 'Ended');

-- CreateEnum
CREATE TYPE "HostingType" AS ENUM ('ClientOnPremise', 'ClientCloud', 'EraHosted');

-- CreateEnum
CREATE TYPE "InstallationStatus" AS ENUM ('Planned', 'Active', 'Decommissioned');

-- CreateEnum
CREATE TYPE "CustomizationStatus" AS ENUM ('Active', 'Retired');

-- CreateEnum
CREATE TYPE "TechnologyRole" AS ENUM ('Runtime', 'Framework', 'Database', 'Server', 'OperatingSystem', 'Other');

-- CreateEnum
CREATE TYPE "TechnologySource" AS ENUM ('Inherited', 'Overridden');

-- CreateEnum
CREATE TYPE "ComplianceFlag" AS ENUM ('Supported', 'Outdated', 'Unsupported', 'Unknown');

-- CreateEnum
CREATE TYPE "DependencyEcosystem" AS ENUM ('Maven', 'Npm', 'NuGet', 'PyPI', 'Pub', 'Other');

-- CreateEnum
CREATE TYPE "DependencyScope" AS ENUM ('Runtime', 'Build', 'Test');

-- CreateEnum
CREATE TYPE "DependencyComparisonStatus" AS ENUM ('Equal', 'Outdated', 'Newer', 'Unknown');

-- CreateTable
CREATE TABLE "session" (
    "sid" VARCHAR NOT NULL,
    "sess" JSONB NOT NULL,
    "expire" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("sid")
);

-- CreateTable
CREATE TABLE "users" (
    "id" BIGSERIAL NOT NULL,
    "username" VARCHAR(60) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'Active',
    "department" VARCHAR(100),
    "job_title" VARCHAR(100),
    "phone" VARCHAR(30),
    "time_zone" VARCHAR(50) NOT NULL DEFAULT 'Asia/Dhaka',
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret_enc" BYTEA,
    "failed_login_count" SMALLINT NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "password_changed_at" TIMESTAMP(3),
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "module_code" VARCHAR(30) NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" BIGSERIAL NOT NULL,
    "role_id" BIGINT NOT NULL,
    "permission_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "role_id" BIGINT NOT NULL,
    "valid_from" DATE,
    "valid_to" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_scopes" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "scope_type" "ScopeType" NOT NULL,
    "scope_id" BIGINT NOT NULL,
    "access_mode" "ScopeAccessMode" NOT NULL DEFAULT 'ReadWrite',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "user_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lookup_values" (
    "id" BIGSERIAL NOT NULL,
    "list_code" VARCHAR(50) NOT NULL,
    "value_code" VARCHAR(50) NOT NULL,
    "display_name" VARCHAR(100) NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "lookup_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "id" BIGSERIAL NOT NULL,
    "setting_key" VARCHAR(100) NOT NULL,
    "setting_value" JSONB NOT NULL,
    "value_type" "SettingValueType" NOT NULL,
    "description" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_policies" (
    "id" BIGSERIAL NOT NULL,
    "severity" "SlaSeverity" NOT NULL,
    "environment_type" "EnvironmentType" NOT NULL DEFAULT 'Production',
    "product_id" BIGINT,
    "target_days" SMALLINT NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sla_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_views" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "screen_code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "filter_json" JSONB NOT NULL,
    "columns_json" JSONB,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_shared" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "saved_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" BIGSERIAL NOT NULL,
    "batch_code" VARCHAR(30) NOT NULL,
    "import_type" VARCHAR(40) NOT NULL,
    "mode" "ImportMode" NOT NULL DEFAULT 'ValidRowsOnly',
    "file_name" VARCHAR(255) NOT NULL,
    "file_sha256" CHAR(64) NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'Uploaded',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "committed_rows" INTEGER NOT NULL DEFAULT 0,
    "started_by" BIGINT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_job_errors" (
    "id" BIGSERIAL NOT NULL,
    "import_job_id" BIGINT NOT NULL,
    "row_number" INTEGER NOT NULL,
    "column_name" VARCHAR(80),
    "error_code" VARCHAR(12) NOT NULL,
    "error_message" VARCHAR(500) NOT NULL,
    "raw_value" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT,

    CONSTRAINT "import_job_errors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "record_drafts" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "screen_code" VARCHAR(40) NOT NULL,
    "record_ref" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "record_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" BIGINT,
    "user_name" VARCHAR(120) NOT NULL,
    "module_code" VARCHAR(30) NOT NULL,
    "action" "AuditAction" NOT NULL,
    "record_type" VARCHAR(30),
    "record_id" BIGINT,
    "previous_value" JSONB,
    "new_value" JSONB,
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(255),
    "correlation_id" VARCHAR(40),
    "previous_hash" CHAR(64) NOT NULL,
    "entry_hash" CHAR(64) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "product_type" VARCHAR(30),
    "status" "ProductStatus" NOT NULL DEFAULT 'Active',
    "owner_user_id" BIGINT,
    "technical_lead_id" BIGINT,
    "business_criticality" "BusinessCriticality" NOT NULL DEFAULT 'Medium',
    "data_classification" "DataClassification" NOT NULL DEFAULT 'Confidential',
    "handles_financial_data" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applications" (
    "id" BIGSERIAL NOT NULL,
    "product_id" BIGINT NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "application_type" "ApplicationType" NOT NULL,
    "is_internet_facing" BOOLEAN NOT NULL DEFAULT false,
    "handles_sensitive_data" BOOLEAN NOT NULL DEFAULT false,
    "technical_lead_id" BIGINT,
    "repository_reference" VARCHAR(255),
    "status" "ApplicationStatus" NOT NULL DEFAULT 'Active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "modules" (
    "id" BIGSERIAL NOT NULL,
    "application_id" BIGINT NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(1000),
    "criticality" "BusinessCriticality" NOT NULL DEFAULT 'Medium',
    "owner_user_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_versions" (
    "id" BIGSERIAL NOT NULL,
    "product_id" BIGINT NOT NULL,
    "application_id" BIGINT,
    "version_label" VARCHAR(40) NOT NULL,
    "release_date" DATE,
    "support_status" "SupportStatus" NOT NULL DEFAULT 'Supported',
    "end_of_support_date" DATE,
    "is_current_stable" BOOLEAN NOT NULL DEFAULT false,
    "release_notes_reference" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "product_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "client_category" VARCHAR(30) NOT NULL,
    "status" "ClientStatus" NOT NULL DEFAULT 'Active',
    "relationship_owner_id" BIGINT,
    "country" VARCHAR(60) NOT NULL DEFAULT 'Bangladesh',
    "security_contact_name" VARCHAR(120),
    "security_contact_email" VARCHAR(255),
    "confirmation_required" BOOLEAN NOT NULL DEFAULT false,
    "contract_reference" VARCHAR(80),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_products" (
    "id" BIGSERIAL NOT NULL,
    "client_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "contract_reference" VARCHAR(80),
    "start_date" DATE,
    "support_status" "ClientProductSupportStatus" NOT NULL DEFAULT 'Active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "client_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "environments" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "is_production" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "environments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_installations" (
    "id" BIGSERIAL NOT NULL,
    "client_id" BIGINT NOT NULL,
    "product_id" BIGINT NOT NULL,
    "application_id" BIGINT NOT NULL,
    "environment_id" BIGINT NOT NULL,
    "deployed_version_id" BIGINT,
    "hosting_type" "HostingType" NOT NULL DEFAULT 'ClientOnPremise',
    "base_url" VARCHAR(255),
    "go_live_date" DATE,
    "status" "InstallationStatus" NOT NULL DEFAULT 'Planned',
    "version_changed_on" DATE,
    "support_owner_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "client_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_customizations" (
    "id" BIGSERIAL NOT NULL,
    "installation_id" BIGINT NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "base_version_id" BIGINT,
    "security_relevant" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_on" DATE,
    "status" "CustomizationStatus" NOT NULL DEFAULT 'Active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "client_customizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "technologies" (
    "id" BIGSERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "vendor" VARCHAR(120),
    "description" VARCHAR(1000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "technologies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "technology_versions" (
    "id" BIGSERIAL NOT NULL,
    "technology_id" BIGINT NOT NULL,
    "version_label" VARCHAR(40) NOT NULL,
    "support_status" "SupportStatus" NOT NULL DEFAULT 'Supported',
    "release_date" DATE,
    "end_of_support_date" DATE,
    "is_recommended" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(1000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "technology_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_technologies" (
    "id" BIGSERIAL NOT NULL,
    "application_id" BIGINT NOT NULL,
    "technology_version_id" BIGINT NOT NULL,
    "role" "TechnologyRole" NOT NULL DEFAULT 'Other',
    "is_baseline" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "application_technologies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "installation_technologies" (
    "id" BIGSERIAL NOT NULL,
    "installation_id" BIGINT NOT NULL,
    "technology_version_id" BIGINT NOT NULL,
    "source" "TechnologySource" NOT NULL DEFAULT 'Inherited',
    "override_reason" VARCHAR(500),
    "verified_on" DATE,
    "compliance_flag" "ComplianceFlag" NOT NULL DEFAULT 'Unknown',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "installation_technologies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dependencies" (
    "id" BIGSERIAL NOT NULL,
    "ecosystem" "DependencyEcosystem" NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "license_name" VARCHAR(80),
    "description" VARCHAR(1000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_dependencies" (
    "id" BIGSERIAL NOT NULL,
    "application_id" BIGINT NOT NULL,
    "dependency_id" BIGINT NOT NULL,
    "baseline_version" VARCHAR(40) NOT NULL,
    "recommended_version" VARCHAR(40),
    "scope" "DependencyScope" NOT NULL DEFAULT 'Runtime',
    "is_direct" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "application_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_dependency_versions" (
    "id" BIGSERIAL NOT NULL,
    "installation_id" BIGINT NOT NULL,
    "dependency_id" BIGINT NOT NULL,
    "installed_version" VARCHAR(40) NOT NULL,
    "source" "TechnologySource" NOT NULL DEFAULT 'Inherited',
    "override_reason" VARCHAR(500),
    "comparison_status" "DependencyComparisonStatus" NOT NULL DEFAULT 'Unknown',
    "last_checked_on" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "client_dependency_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IDX_session_expire" ON "session"("expire");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_id_permission_id_key" ON "role_permissions"("role_id", "permission_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE INDEX "user_scopes_scope_type_scope_id_idx" ON "user_scopes"("scope_type", "scope_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_scopes_user_id_scope_type_scope_id_key" ON "user_scopes"("user_id", "scope_type", "scope_id");

-- CreateIndex
CREATE INDEX "lookup_values_list_code_sort_order_idx" ON "lookup_values"("list_code", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "lookup_values_list_code_value_code_key" ON "lookup_values"("list_code", "value_code");

-- CreateIndex
CREATE UNIQUE INDEX "system_settings_setting_key_key" ON "system_settings"("setting_key");

-- CreateIndex
CREATE INDEX "sla_policies_severity_environment_type_idx" ON "sla_policies"("severity", "environment_type");

-- CreateIndex
CREATE INDEX "saved_views_user_id_screen_code_idx" ON "saved_views"("user_id", "screen_code");

-- CreateIndex
CREATE UNIQUE INDEX "saved_views_user_id_screen_code_name_key" ON "saved_views"("user_id", "screen_code", "name");

-- CreateIndex
CREATE UNIQUE INDEX "import_jobs_batch_code_key" ON "import_jobs"("batch_code");

-- CreateIndex
CREATE INDEX "import_jobs_import_type_started_at_idx" ON "import_jobs"("import_type", "started_at");

-- CreateIndex
CREATE INDEX "import_jobs_status_idx" ON "import_jobs"("status");

-- CreateIndex
CREATE INDEX "import_job_errors_import_job_id_idx" ON "import_job_errors"("import_job_id");

-- CreateIndex
CREATE INDEX "record_drafts_user_id_updated_at_idx" ON "record_drafts"("user_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "record_drafts_user_id_screen_code_record_ref_key" ON "record_drafts"("user_id", "screen_code", "record_ref");

-- CreateIndex
CREATE INDEX "audit_logs_module_code_record_id_idx" ON "audit_logs"("module_code", "record_id");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_idx" ON "audit_logs"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_occurred_at_idx" ON "audit_logs"("occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "products_code_key" ON "products"("code");

-- CreateIndex
CREATE UNIQUE INDEX "products_name_key" ON "products"("name");

-- CreateIndex
CREATE INDEX "products_status_idx" ON "products"("status");

-- CreateIndex
CREATE INDEX "products_owner_user_id_idx" ON "products"("owner_user_id");

-- CreateIndex
CREATE INDEX "applications_application_type_idx" ON "applications"("application_type");

-- CreateIndex
CREATE UNIQUE INDEX "applications_product_id_code_key" ON "applications"("product_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "modules_application_id_name_key" ON "modules"("application_id", "name");

-- CreateIndex
CREATE INDEX "product_versions_product_id_release_date_idx" ON "product_versions"("product_id", "release_date");

-- CreateIndex
CREATE UNIQUE INDEX "product_versions_product_id_application_id_version_label_key" ON "product_versions"("product_id", "application_id", "version_label");

-- CreateIndex
CREATE UNIQUE INDEX "clients_code_key" ON "clients"("code");

-- CreateIndex
CREATE UNIQUE INDEX "clients_name_key" ON "clients"("name");

-- CreateIndex
CREATE INDEX "clients_status_idx" ON "clients"("status");

-- CreateIndex
CREATE INDEX "client_products_product_id_idx" ON "client_products"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "client_products_client_id_product_id_key" ON "client_products"("client_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "environments_code_key" ON "environments"("code");

-- CreateIndex
CREATE INDEX "client_installations_application_id_idx" ON "client_installations"("application_id");

-- CreateIndex
CREATE INDEX "client_installations_deployed_version_id_idx" ON "client_installations"("deployed_version_id");

-- CreateIndex
CREATE INDEX "client_installations_environment_id_idx" ON "client_installations"("environment_id");

-- CreateIndex
CREATE UNIQUE INDEX "client_installations_client_id_application_id_environment_i_key" ON "client_installations"("client_id", "application_id", "environment_id");

-- CreateIndex
CREATE INDEX "client_customizations_installation_id_idx" ON "client_customizations"("installation_id");

-- CreateIndex
CREATE INDEX "technologies_category_idx" ON "technologies"("category");

-- CreateIndex
CREATE UNIQUE INDEX "technologies_name_category_key" ON "technologies"("name", "category");

-- CreateIndex
CREATE INDEX "technology_versions_support_status_end_of_support_date_idx" ON "technology_versions"("support_status", "end_of_support_date");

-- CreateIndex
CREATE UNIQUE INDEX "technology_versions_technology_id_version_label_key" ON "technology_versions"("technology_id", "version_label");

-- CreateIndex
CREATE INDEX "application_technologies_technology_version_id_idx" ON "application_technologies"("technology_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_technologies_application_id_technology_version__key" ON "application_technologies"("application_id", "technology_version_id");

-- CreateIndex
CREATE INDEX "installation_technologies_technology_version_id_source_idx" ON "installation_technologies"("technology_version_id", "source");

-- CreateIndex
CREATE UNIQUE INDEX "installation_technologies_installation_id_technology_versio_key" ON "installation_technologies"("installation_id", "technology_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "dependencies_ecosystem_name_key" ON "dependencies"("ecosystem", "name");

-- CreateIndex
CREATE INDEX "application_dependencies_dependency_id_idx" ON "application_dependencies"("dependency_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_dependencies_application_id_dependency_id_key" ON "application_dependencies"("application_id", "dependency_id");

-- CreateIndex
CREATE INDEX "client_dependency_versions_dependency_id_comparison_status_idx" ON "client_dependency_versions"("dependency_id", "comparison_status");

-- CreateIndex
CREATE UNIQUE INDEX "client_dependency_versions_installation_id_dependency_id_key" ON "client_dependency_versions"("installation_id", "dependency_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_started_by_fkey" FOREIGN KEY ("started_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_job_errors" ADD CONSTRAINT "import_job_errors_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_drafts" ADD CONSTRAINT "record_drafts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_technical_lead_id_fkey" FOREIGN KEY ("technical_lead_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_technical_lead_id_fkey" FOREIGN KEY ("technical_lead_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modules" ADD CONSTRAINT "modules_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modules" ADD CONSTRAINT "modules_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_versions" ADD CONSTRAINT "product_versions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_versions" ADD CONSTRAINT "product_versions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_relationship_owner_id_fkey" FOREIGN KEY ("relationship_owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_products" ADD CONSTRAINT "client_products_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_products" ADD CONSTRAINT "client_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_installations" ADD CONSTRAINT "client_installations_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_installations" ADD CONSTRAINT "client_installations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_installations" ADD CONSTRAINT "client_installations_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_installations" ADD CONSTRAINT "client_installations_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_installations" ADD CONSTRAINT "client_installations_deployed_version_id_fkey" FOREIGN KEY ("deployed_version_id") REFERENCES "product_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_installations" ADD CONSTRAINT "client_installations_support_owner_id_fkey" FOREIGN KEY ("support_owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_customizations" ADD CONSTRAINT "client_customizations_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "client_installations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_customizations" ADD CONSTRAINT "client_customizations_base_version_id_fkey" FOREIGN KEY ("base_version_id") REFERENCES "product_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technology_versions" ADD CONSTRAINT "technology_versions_technology_id_fkey" FOREIGN KEY ("technology_id") REFERENCES "technologies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_technologies" ADD CONSTRAINT "application_technologies_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_technologies" ADD CONSTRAINT "application_technologies_technology_version_id_fkey" FOREIGN KEY ("technology_version_id") REFERENCES "technology_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installation_technologies" ADD CONSTRAINT "installation_technologies_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "client_installations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installation_technologies" ADD CONSTRAINT "installation_technologies_technology_version_id_fkey" FOREIGN KEY ("technology_version_id") REFERENCES "technology_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_dependencies" ADD CONSTRAINT "application_dependencies_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_dependencies" ADD CONSTRAINT "application_dependencies_dependency_id_fkey" FOREIGN KEY ("dependency_id") REFERENCES "dependencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_dependency_versions" ADD CONSTRAINT "client_dependency_versions_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "client_installations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_dependency_versions" ADD CONSTRAINT "client_dependency_versions_dependency_id_fkey" FOREIGN KEY ("dependency_id") REFERENCES "dependencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

