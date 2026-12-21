-- CreateTable
CREATE TABLE "risk_acceptances" (
    "id" BIGSERIAL NOT NULL,
    "instance_id" BIGINT NOT NULL,
    "justification" TEXT NOT NULL,
    "requested_by_user_id" BIGINT NOT NULL,
    "requested_on" DATE NOT NULL,
    "approved_by_user_id" BIGINT,
    "approved_on" DATE,
    "expires_on" DATE,
    "revoked_by_user_id" BIGINT,
    "revoked_on" DATE,
    "revoke_reason" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3),
    "updated_by" BIGINT,
    "row_version" INTEGER NOT NULL DEFAULT 0,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "risk_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "risk_acceptances_instance_id_key" ON "risk_acceptances"("instance_id");

-- CreateIndex
CREATE INDEX "risk_acceptances_requested_by_user_id_idx" ON "risk_acceptances"("requested_by_user_id");

-- CreateIndex
CREATE INDEX "risk_acceptances_approved_by_user_id_idx" ON "risk_acceptances"("approved_by_user_id");

-- CreateIndex
CREATE INDEX "risk_acceptances_expires_on_idx" ON "risk_acceptances"("expires_on");

-- AddForeignKey
ALTER TABLE "risk_acceptances" ADD CONSTRAINT "risk_acceptances_instance_id_fkey" FOREIGN KEY ("instance_id") REFERENCES "affected_client_installations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_acceptances" ADD CONSTRAINT "risk_acceptances_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_acceptances" ADD CONSTRAINT "risk_acceptances_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_acceptances" ADD CONSTRAINT "risk_acceptances_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

