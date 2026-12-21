-- CreateEnum
CREATE TYPE "TestType" AS ENUM ('InternalVapt', 'ExternalVapt', 'CodeReview', 'ClientVapt', 'Scanner', 'ChecklistBased', 'Retest');

-- CreateEnum
CREATE TYPE "TestStatus" AS ENUM ('Planned', 'InProgress', 'Completed', 'PartiallyTested', 'RetestingRequired', 'RetestingCompleted');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('Open', 'Linked', 'Rejected');

-- CreateEnum
CREATE TYPE "ClientFindingStatus" AS ENUM ('Received', 'UnderReview', 'Disputed', 'InRemediation', 'FixDelivered', 'RetestPending', 'Closed', 'Rejected');

-- AlterEnum
ALTER TYPE "StatusHistoryEntityType" ADD VALUE 'SecurityTest';

-- AlterTable
ALTER TABLE "vulnerability_sources" ADD COLUMN     "client_finding_id" BIGINT,
ADD COLUMN     "security_test_id" BIGINT;

-- CreateTable
CREATE TABLE "security_tests" (
    "id" BIGSERIAL NOT NULL,
    "test_code" VARCHAR(20) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "test_type" "TestType" NOT NULL,
    "application_id" BIGINT NOT NULL,
    "product_version_id" BIGINT NOT NULL,
    "environment_id" BIGINT NOT NULL,
    "client_id" BIGINT,
    "tester_name" VARCHAR(120) NOT NULL,
    "tester_organization" VARCHAR(120),
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" "TestStatus" NOT NULL DEFAULT 'Planned',
    "scope_description" TEXT NOT NULL,
    "report_reference" VARCHAR(255),
    "valid_until" DATE,
    "original_test_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "security_tests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_findings" (
    "id" BIGSERIAL NOT NULL,
    "security_test_id" BIGINT NOT NULL,
    "finding_reference" VARCHAR(40) NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "severity" "Severity" NOT NULL,
    "cvss_score" DECIMAL(3,1),
    "location" VARCHAR(255),
    "description" TEXT,
    "status" "FindingStatus" NOT NULL DEFAULT 'Open',
    "vulnerability_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "security_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_findings" (
    "id" BIGSERIAL NOT NULL,
    "client_id" BIGINT NOT NULL,
    "client_reference" VARCHAR(80) NOT NULL,
    "vulnerability_id" BIGINT NOT NULL,
    "instance_id" BIGINT,
    "security_test_id" BIGINT,
    "client_severity" "Severity" NOT NULL,
    "client_deadline" DATE,
    "reported_on" DATE NOT NULL,
    "status" "ClientFindingStatus" NOT NULL DEFAULT 'Received',
    "dispute_reason" TEXT,
    "client_confirmed_on" DATE,
    "closure_evidence_reference" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "client_findings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "security_tests_test_code_key" ON "security_tests"("test_code");

-- CreateIndex
CREATE INDEX "security_tests_application_id_environment_id_product_versio_idx" ON "security_tests"("application_id", "environment_id", "product_version_id");

-- CreateIndex
CREATE INDEX "security_tests_status_idx" ON "security_tests"("status");

-- CreateIndex
CREATE INDEX "security_tests_valid_until_idx" ON "security_tests"("valid_until");

-- CreateIndex
CREATE INDEX "security_tests_original_test_id_idx" ON "security_tests"("original_test_id");

-- CreateIndex
CREATE INDEX "security_findings_vulnerability_id_idx" ON "security_findings"("vulnerability_id");

-- CreateIndex
CREATE INDEX "security_findings_severity_idx" ON "security_findings"("severity");

-- CreateIndex
CREATE UNIQUE INDEX "security_findings_security_test_id_finding_reference_key" ON "security_findings"("security_test_id", "finding_reference");

-- CreateIndex
CREATE INDEX "client_findings_vulnerability_id_idx" ON "client_findings"("vulnerability_id");

-- CreateIndex
CREATE INDEX "client_findings_client_id_client_deadline_idx" ON "client_findings"("client_id", "client_deadline");

-- CreateIndex
CREATE INDEX "client_findings_status_idx" ON "client_findings"("status");

-- CreateIndex
CREATE UNIQUE INDEX "client_findings_client_id_client_reference_key" ON "client_findings"("client_id", "client_reference");

-- CreateIndex
CREATE INDEX "vulnerability_sources_security_test_id_idx" ON "vulnerability_sources"("security_test_id");

-- CreateIndex
CREATE INDEX "vulnerability_sources_client_finding_id_idx" ON "vulnerability_sources"("client_finding_id");

-- AddForeignKey
ALTER TABLE "vulnerability_sources" ADD CONSTRAINT "vulnerability_sources_security_test_id_fkey" FOREIGN KEY ("security_test_id") REFERENCES "security_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vulnerability_sources" ADD CONSTRAINT "vulnerability_sources_client_finding_id_fkey" FOREIGN KEY ("client_finding_id") REFERENCES "client_findings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_tests" ADD CONSTRAINT "security_tests_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_tests" ADD CONSTRAINT "security_tests_product_version_id_fkey" FOREIGN KEY ("product_version_id") REFERENCES "product_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_tests" ADD CONSTRAINT "security_tests_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_tests" ADD CONSTRAINT "security_tests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_tests" ADD CONSTRAINT "security_tests_original_test_id_fkey" FOREIGN KEY ("original_test_id") REFERENCES "security_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_findings" ADD CONSTRAINT "security_findings_security_test_id_fkey" FOREIGN KEY ("security_test_id") REFERENCES "security_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_findings" ADD CONSTRAINT "security_findings_vulnerability_id_fkey" FOREIGN KEY ("vulnerability_id") REFERENCES "vulnerabilities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_findings" ADD CONSTRAINT "client_findings_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_findings" ADD CONSTRAINT "client_findings_vulnerability_id_fkey" FOREIGN KEY ("vulnerability_id") REFERENCES "vulnerabilities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_findings" ADD CONSTRAINT "client_findings_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "affected_client_installations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_findings" ADD CONSTRAINT "client_findings_security_test_id_fkey" FOREIGN KEY ("security_test_id") REFERENCES "security_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
