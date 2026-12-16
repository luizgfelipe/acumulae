-- Programa por pontos: produtos cadastrados dão pontos, e cada ponto abate um valor fixo da compra.
-- Só acrescenta: os programas por selo e por valor não mudam.

-- AlterEnum
ALTER TYPE "ProgramKind" ADD VALUE 'PONTOS';

-- AlterEnum
ALTER TYPE "LedgerType" ADD VALUE 'MIGRACAO';
ALTER TYPE "LedgerType" ADD VALUE 'ESTORNO_MIGRACAO';

-- AlterTable
ALTER TABLE "loyalty_programs" ADD COLUMN     "point_value_cents" INTEGER,
ADD COLUMN     "min_redeem_points" INTEGER,
ADD COLUMN     "migration_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "migration_max_points" INTEGER;

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "first_redeemed_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "ledger_entries" ADD COLUMN     "discount_cents" INTEGER,
ADD COLUMN     "items" JSONB;

-- AlterTable
ALTER TABLE "checkout_tokens" ADD COLUMN     "items" JSONB;

-- CreateTable
CREATE TABLE "program_products" (
    "id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "program_products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "program_products_program_id_active_idx" ON "program_products"("program_id", "active");

-- AddForeignKey
ALTER TABLE "program_products" ADD CONSTRAINT "program_products_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "loyalty_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Programa por pontos sempre tem o valor do ponto. A comparação é por texto porque um valor novo de enum
-- não pode ser usado na mesma transação em que foi criado.
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_points_kind_check"
  CHECK ("kind"::text <> 'PONTOS' OR ("point_value_cents" IS NOT NULL AND "point_value_cents" > 0));
