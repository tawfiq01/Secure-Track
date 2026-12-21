-- CreateTable
CREATE TABLE "database_type_options" (
    "id" BIGSERIAL NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "database_type_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "database_type_options_name_key" ON "database_type_options"("name");

-- AlterTable: convert database_instances.database_type from the DatabaseType
-- enum to a plain VARCHAR validated against database_type_options instead.
ALTER TABLE "database_instances" ALTER COLUMN "database_type" TYPE VARCHAR(40) USING "database_type"::text;

-- DropEnum
DROP TYPE "DatabaseType";
