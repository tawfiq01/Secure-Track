-- AlterTable: HR-side employee fields, populated via the employee import.
ALTER TABLE "users" ADD COLUMN "employee_id" VARCHAR(30);
ALTER TABLE "users" ADD COLUMN "team" VARCHAR(100);
ALTER TABLE "users" ADD COLUMN "division" VARCHAR(100);
ALTER TABLE "users" ADD COLUMN "grade" VARCHAR(20);
ALTER TABLE "users" ADD COLUMN "reporting_manager_id" BIGINT;

-- CreateIndex
CREATE UNIQUE INDEX "users_employee_id_key" ON "users"("employee_id");
CREATE INDEX "users_reporting_manager_id_idx" ON "users"("reporting_manager_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_reporting_manager_id_fkey" FOREIGN KEY ("reporting_manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable: holds validated rows between import preview and commit.
ALTER TABLE "import_jobs" ADD COLUMN "payload" JSONB;
