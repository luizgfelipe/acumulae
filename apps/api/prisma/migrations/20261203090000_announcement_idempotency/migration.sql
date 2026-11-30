-- AlterTable
ALTER TABLE "announcements" ADD COLUMN     "idempotency_key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "announcements_tenant_id_idempotency_key_key" ON "announcements"("tenant_id", "idempotency_key");

