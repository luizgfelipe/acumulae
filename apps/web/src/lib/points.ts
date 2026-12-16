import { formatMoney, plural } from './format';

/** Programa por pontos: situação do saldo do cliente (vem pronta da API). */
export interface PointsInfo {
  /** Quanto vale 1 ponto, em centavos. */
  valueCents: number;
  /** Quanto vale o saldo, em centavos. */
  balanceCents: number;
  /** Mínimo de pontos a usar em cada compra; null = a partir de 1 ponto. */
  minPoints: number | null;
  /** Quantos pontos faltam no saldo para chegar ao mínimo (0 = já pode usar). */
  missing: number;
}

/** Produto que dá pontos. */
export interface PointProduct {
  id: string;
  name: string;
  priceCents: number;
  points: number;
}

/** Produto guardado no lançamento (com o preço e os pontos da hora da compra). */
export interface PointItem {
  productId: string;
  name: string;
  priceCents: number;
  points: number;
  quantity: number;
}

export const pts = (n: number) => plural(n, 'ponto', 'pontos');

/** "2× Copo pequeno, 1× Copo grande" */
export const itemsLabel = (items: PointItem[]) => items.map((i) => `${i.quantity}× ${i.name}`).join(', ');

/** Mesma conta da API (apps/api/src/loyalty/points.ts): com até `available` pontos, usa todos os que couberem na compra. */
export function pointsDiscount(available: number, purchaseCents: number, valueCents: number) {
  const points = Math.max(0, Math.min(available, Math.floor(purchaseCents / valueCents)));
  const discountCents = points * valueCents;
  return { points, discountCents, toPayCents: purchaseCents - discountCents };
}

/** Regra do programa para o cliente. */
export function pointsRule(valueCents: number, minPoints: number | null) {
  const base = `Cada ponto vale ${formatMoney(valueCents)} de desconto.`;
  return minPoints && minPoints > 1
    ? `${base} Use no mínimo ${pts(minPoints)} (${formatMoney(minPoints * valueCents)}) por compra.`
    : `${base} Use quando quiser, a partir de 1 ponto.`;
}

/** Situação curta do saldo, para os cartões. */
export function pointsStatus(p: PointsInfo, balance: number) {
  if (balance <= 0) return `Cada ponto vale ${formatMoney(p.valueCents)} de desconto`;
  if (p.missing > 0) return `${p.missing === 1 ? 'Falta' : 'Faltam'} ${pts(p.missing)} para poder usar`;
  return `${formatMoney(p.balanceCents)} de desconto para usar`;
}
