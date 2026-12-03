-- Cartão arquivado pelo cliente: sai da carteira, mas o vínculo, o saldo e o histórico continuam.

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN "archived_at" TIMESTAMPTZ(3);
