-- AlterTable
ALTER TABLE "affected_client_installations" ADD COLUMN     "owner_user_id" BIGINT;

-- CreateTable
CREATE TABLE "daily_status_updates" (
    "id" BIGSERIAL NOT NULL,
    "instance_id" BIGINT NOT NULL,
    "note" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,

    CONSTRAINT "daily_status_updates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "daily_status_updates_instance_id_idx" ON "daily_status_updates"("instance_id");

-- CreateIndex
CREATE INDEX "daily_status_updates_created_at_idx" ON "daily_status_updates"("created_at");

-- CreateIndex
CREATE INDEX "affected_client_installations_owner_user_id_idx" ON "affected_client_installations"("owner_user_id");

-- AddForeignKey
ALTER TABLE "affected_client_installations" ADD CONSTRAINT "affected_client_installations_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_status_updates" ADD CONSTRAINT "daily_status_updates_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "affected_client_installations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

