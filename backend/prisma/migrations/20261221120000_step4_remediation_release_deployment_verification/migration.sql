-- AlterTable
ALTER TABLE "affected_client_installations" ADD COLUMN     "deployment_notes" VARCHAR(1000),
ADD COLUMN     "scheduled_deployment_date" DATE,
ADD COLUMN     "verification_evidence" VARCHAR(500),
ADD COLUMN     "verified_by_user_id" BIGINT,
ADD COLUMN     "verified_on" DATE;

-- CreateTable
CREATE TABLE "remediation_records" (
    "id" BIGSERIAL NOT NULL,
    "vulnerability_id" BIGINT NOT NULL,
    "assigned_to_user_id" BIGINT NOT NULL,
    "assigned_on" DATE NOT NULL,
    "planned_fix_date" DATE,
    "actual_fix_date" DATE,
    "fix_version_id" BIGINT,
    "fix_description" TEXT,
    "root_cause" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "remediation_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "remediation_records_vulnerability_id_key" ON "remediation_records"("vulnerability_id");

-- CreateIndex
CREATE INDEX "remediation_records_assigned_to_user_id_idx" ON "remediation_records"("assigned_to_user_id");

-- CreateIndex
CREATE INDEX "remediation_records_fix_version_id_idx" ON "remediation_records"("fix_version_id");

-- AddForeignKey
ALTER TABLE "affected_client_installations" ADD CONSTRAINT "affected_client_installations_verified_by_user_id_fkey" FOREIGN KEY ("verified_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remediation_records" ADD CONSTRAINT "remediation_records_vulnerability_id_fkey" FOREIGN KEY ("vulnerability_id") REFERENCES "vulnerabilities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remediation_records" ADD CONSTRAINT "remediation_records_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remediation_records" ADD CONSTRAINT "remediation_records_fix_version_id_fkey" FOREIGN KEY ("fix_version_id") REFERENCES "product_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

