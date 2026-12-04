-- Cinco modelos de cartão a mais (planos com `card_customization`). Os três primeiros, e a cor secundária,
-- passam a valer em todos os planos; a regra fica no código (src/common/branding.ts).

-- AlterEnum
ALTER TYPE "CardStyle" ADD VALUE 'LISTRAS';
ALTER TYPE "CardStyle" ADD VALUE 'PONTILHADO';
ALTER TYPE "CardStyle" ADD VALUE 'BRILHO';
ALTER TYPE "CardStyle" ADD VALUE 'NOITE';
ALTER TYPE "CardStyle" ADD VALUE 'SUAVE';
