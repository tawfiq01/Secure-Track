-- DropIndex
DROP INDEX "application_technologies_application_id_technology_version__key";

-- AlterTable
ALTER TABLE "application_technologies" ADD COLUMN "product_version_id" BIGINT;

-- CreateIndex
CREATE INDEX "application_technologies_product_version_id_idx" ON "application_technologies"("product_version_id");

-- AddForeignKey
ALTER TABLE "application_technologies" ADD CONSTRAINT "application_technologies_product_version_id_fkey" FOREIGN KEY ("product_version_id") REFERENCES "product_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
