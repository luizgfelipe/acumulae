-- O limite de notificações passa a ser por unidade contratada (inclusas + extras), somado numa cota única do
-- estabelecimento: Profissional e Piloto 5 por unidade, Rede 8 por unidade (3 inclusas = 24), Essencial 1.
ALTER TABLE "plans" RENAME COLUMN "max_announcements_per_month" TO "announcements_per_store";
ALTER TABLE "plans" ALTER COLUMN "announcements_per_store" SET DEFAULT 1;
UPDATE "plans" SET "announcements_per_store" = 5, "updated_at" = CURRENT_TIMESTAMP WHERE "code" IN ('PROFISSIONAL', 'PILOTO');
UPDATE "plans" SET "announcements_per_store" = 8, "updated_at" = CURRENT_TIMESTAMP WHERE "code" = 'REDE';
