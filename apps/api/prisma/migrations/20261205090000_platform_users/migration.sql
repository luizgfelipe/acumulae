-- Área da plataforma: papel de plataforma no usuário (ADMIN ou DEVELOPER) e autor na auditoria.
CREATE TYPE "PlatformRole" AS ENUM ('ADMIN', 'DEVELOPER');

ALTER TABLE "staff_users" ADD COLUMN "platform_role" "PlatformRole";

-- null = chamada feita com a chave da plataforma (X-Platform-Key).
ALTER TABLE "platform_audit_log" ADD COLUMN "staff_user_id" UUID;
ALTER TABLE "platform_audit_log"
  ADD CONSTRAINT "platform_audit_log_staff_user_id_fkey"
  FOREIGN KEY ("staff_user_id") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "platform_audit_log_created_at_idx" ON "platform_audit_log"("created_at");
