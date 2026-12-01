-- WhatsApp de atendimento do estabelecimento (E.164), mostrado no cartão do cliente. null = sem botão.
ALTER TABLE "tenants" ADD COLUMN "whatsapp" TEXT;
