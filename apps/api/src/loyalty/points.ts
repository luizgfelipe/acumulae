import { LoyaltyProgram, Prisma } from '@prisma/client';
import { z } from 'zod';
import { badRequest } from '../common/errors';
import { tr } from '../common/region';
import { MAX_AMOUNT_PER_ENTRY_CENTS, formatMoney } from './value';

/**
 * Programa por pontos: cada produto cadastrado dá uma quantidade fixa de pontos, e no resgate cada ponto
 * abate `pointValueCents` da compra. Tudo em inteiros (pontos e centavos).
 */

/** Maior quantidade de pontos de um produto ou de uma migração. */
export const MAX_POINTS = 100_000;

/** Produto escolhido no caixa. */
export const pointItemsSchema = z
  .array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(99) }))
  .min(1)
  .max(100);
export type PointItemInput = z.infer<typeof pointItemsSchema>[number];

/** Cópia do produto guardada no lançamento: mudar o cadastro depois não altera o histórico. */
export interface PointItem {
  productId: string;
  name: string;
  priceCents: number;
  /** Pontos de 1 unidade. */
  points: number;
  quantity: number;
}

/** Junta o que o caixa escolheu com os produtos do programa. Produto repetido soma as quantidades. */
export function buildItems(products: Array<{ id: string; name: string; priceCents: number; points: number }>, input: PointItemInput[]): PointItem[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const out = new Map<string, PointItem>();
  for (const i of input) {
    const p = byId.get(i.productId);
    if (!p) {
      throw badRequest(
        'PRODUCT_NOT_FOUND',
        tr('Um dos produtos não está mais disponível. Busque o cliente novamente.', 'Um dos produtos já não está disponível. Procure o cliente novamente.'),
      );
    }
    const current = out.get(p.id);
    if (current) current.quantity += i.quantity;
    else out.set(p.id, { productId: p.id, name: p.name, priceCents: p.priceCents, points: p.points, quantity: i.quantity });
  }
  return [...out.values()];
}

/** Total da compra e pontos dos produtos, com o mesmo teto de proteção do programa por valor. */
export function itemTotals(items: PointItem[]) {
  const amountCents = items.reduce((s, i) => s + i.priceCents * i.quantity, 0);
  const points = items.reduce((s, i) => s + i.points * i.quantity, 0);
  assertPurchase(amountCents);
  return { amountCents, points };
}

export function assertPurchase(amountCents: number) {
  if (amountCents > MAX_AMOUNT_PER_ENTRY_CENTS) {
    const max = formatMoney(MAX_AMOUNT_PER_ENTRY_CENTS);
    throw badRequest('AMOUNT_ABOVE_LIMIT', tr(`O valor máximo por lançamento é ${max}.`, `O valor máximo por registo é ${max}.`));
  }
}

/** Abatimento: usa todos os pontos que couberem na compra, sem passar do total dela. */
export function pointsDiscount(balance: number, purchaseCents: number, pointValueCents: number) {
  const points = Math.max(0, Math.min(balance, Math.floor(purchaseCents / pointValueCents)));
  const discountCents = points * pointValueCents;
  return { points, discountCents, toPayCents: purchaseCents - discountCents };
}

export interface PointsSummary {
  /** Quanto vale 1 ponto, em centavos. */
  valueCents: number;
  /** Quanto vale o saldo, em centavos. */
  balanceCents: number;
  /** Mínimo que ainda vale para este cliente; null = já pode usar a partir de 1 ponto. */
  minPoints: number | null;
  /** Quantos pontos faltam para poder usar (0 = já pode). */
  missing: number;
}

/** Situação dos pontos do cliente. O mínimo só vale até o primeiro resgate. */
export function pointsSummary(
  p: Pick<LoyaltyProgram, 'kind' | 'pointValueCents' | 'minRedeemPoints'>,
  balance: number,
  firstRedeemedAt: Date | null | undefined,
): PointsSummary | null {
  if (p.kind !== 'PONTOS' || !p.pointValueCents) return null;
  const minPoints = firstRedeemedAt ? null : p.minRedeemPoints;
  return { valueCents: p.pointValueCents, balanceCents: balance * p.pointValueCents, minPoints, missing: Math.max(0, (minPoints ?? 1) - balance) };
}

/** Produtos ativos, na ordem do cadastro (caixa e app do cliente). */
export const ACTIVE_PRODUCTS = {
  where: { active: true },
  orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  select: { id: true, name: true, priceCents: true, points: true },
} satisfies Prisma.LoyaltyProgram$productsArgs;

/**
 * O que conta como visita: consumo lançado ou compra paga com pontos (que não gera pontos novos, então não
 * tem consumo junto). A migração do cartão antigo não é visita.
 */
export const VISIT_WHERE = {
  OR: [{ type: 'CREDITO' }, { type: 'RESGATE', discountCents: { not: null } }],
} satisfies Prisma.LedgerEntryWhereInput;
/** A mesma regra em SQL, para a tabela `ledger_entries` com o apelido `e`. */
export const VISIT_SQL = Prisma.sql`(e.type = 'CREDITO' OR (e.type = 'RESGATE' AND e.discount_cents IS NOT NULL))`;

/** Resgate de pontos (os resgates de recompensa são contados pela tabela `rewards`). */
export const POINTS_REDEEM_WHERE = { type: 'RESGATE', discountCents: { not: null }, reversedBy: { is: null } } satisfies Prisma.LedgerEntryWhereInput;
