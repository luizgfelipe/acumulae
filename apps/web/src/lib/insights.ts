import { LOCALE } from './region';

/** Resposta de GET /api/admin/insights (Profissional e Rede). Visita = um dia com lançamento, por cliente. */
export interface InsightsMonth {
  /** "AAAA-MM". */
  month: string;
  visits: number;
  customers: number;
  /** Primeira visita no estabelecimento foi neste mês. */
  newCustomers: number;
  /** Já tinham vindo antes deste mês. */
  returningCustomers: number;
}

export interface InsightsPeriod {
  newMembers: number;
  stamps: number;
  entries: number;
  rewardsUnlocked: number;
  rewardsRedeemed: number;
  visits: number;
  customers: number;
  newCustomers: number;
  returningCustomers: number;
}

export interface Insights {
  months: 6 | 12;
  /** Unidade do filtro; null = o estabelecimento inteiro. */
  storeId: string | null;
  currentMonth: string;
  series: InsightsMonth[];
  /** Mês escolhido contra o anterior; `partial` = mês em andamento, comparado com o mesmo trecho do anterior. */
  comparison: { month: string; partial: boolean; previousMonth: string; current: InsightsPeriod; previous: InsightsPeriod };
  interval: {
    /** Metade dos retornos acontece em até N dias; null = ninguém voltou no período. */
    medianDays: number | null;
    returns: number;
    customers: number;
    buckets: Array<{ from: number; to: number | null; count: number }>;
  };
  /** Retorno depois da primeira visita, por mês de entrada. `closed30`/`closed60`: todos já tiveram 30/60 dias para voltar. */
  cohorts: Array<{ month: string; customers: number; returned30: number; returned60: number; closed30: boolean; closed60: boolean }>;
  /** Clientes do mês escolhido por número de visitas no mês: 1, 2 a 3, 4 ou mais. */
  frequency: { month: string; once: number; few: number; many: number };
  rewards: {
    series: Array<{ month: string; unlocked: number; redeemed: number }>;
    /** Medianas, em dias; null = sem recompensa no período. */
    daysToComplete: number | null;
    daysToRedeem: number | null;
    /** Das liberadas no período, quantas já foram resgatadas. */
    unlocked: number;
    redeemedOfUnlocked: number;
  };
  /** Visitas por dia da semana (1 = segunda … 7 = domingo) e hora; só as combinações com visita. */
  heatmap: Array<{ weekday: number; hour: number; visits: number }>;
  /** Compras do programa por valor, por mês; null = sem programa por valor. */
  spend: Array<{ month: string; amountCents: number; purchases: number }> | null;
  /** Últimas notificações: dos que receberam, quantos vieram nos `windowDays` dias seguintes. `closed` = a janela já passou. */
  announcements: { windowDays: number; items: Array<{ id: string; title: string; sentAt: string; recipients: number; came: number; closed: boolean }> };
  /** Clientes que passaram do dobro do próprio intervalo habitual; `total` conta todos, `items` traz os que sumiram há menos tempo. */
  atRisk: { total: number; maxDays: number; items: Array<{ membershipId: string; name: string; visits: number; usualDays: number; daysSince: number }> };
}

const monthDate = (month: string) => new Date(`${month}-15T12:00:00Z`);

/** "2026-12" → "dez". */
export const monthShort = (month: string) => monthDate(month).toLocaleDateString(LOCALE, { month: 'short', timeZone: 'UTC' }).replace('.', '');

/** "2026-12" → "dezembro". */
export const monthName = (month: string) => monthDate(month).toLocaleDateString(LOCALE, { month: 'long', timeZone: 'UTC' });

/** "2026-12" → "dezembro de 2026". */
export const monthLong = (month: string) => monthDate(month).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Meses de `first` a `last` ("AAAA-MM"), do mais recente para o mais antigo. */
export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let d = monthDate(last); out.length < 60; d.setUTCMonth(d.getUTCMonth() - 1)) {
    const m = d.toISOString().slice(0, 7);
    if (m < first) break;
    out.push(m);
  }
  return out;
}

/** Rótulo do eixo: o ano aparece no primeiro mês e em cada janeiro ("jan/27"). */
export const monthTick = (month: string, index: number) => (index === 0 || month.endsWith('-01') ? `${monthShort(month)}/${month.slice(2, 4)}` : monthShort(month));

export const bucketLabel = (b: { from: number; to: number | null }) => (b.to === null ? `mais de ${b.from - 1} dias` : b.from === 1 ? `até ${b.to} dias` : `${b.from} a ${b.to} dias`);

/** Rótulo curto do eixo (a unidade, dias, está no subtítulo do gráfico): "até 7", "8–15", "61+". */
export const bucketShort = (b: { from: number; to: number | null }) => (b.to === null ? `${b.from}+` : b.from === 1 ? `até ${b.to}` : `${b.from}–${b.to}`);

/** Variação em % (arredondada); null quando não há base de comparação. */
export const changePct = (current: number, previous: number) => (previous > 0 ? Math.round(((current - previous) / previous) * 100) : null);

/** Parte de um todo em % (arredondada); null com o todo zerado. */
export const sharePct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);
