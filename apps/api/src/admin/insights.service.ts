import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { localDay, localToUtc, timeZone } from '../common/time';
import { effectivePlan, planFeatureError } from '../plans/plans';
import { PrismaService } from '../prisma/prisma.service';
import type { AdminCtx } from './admin.service';

export const insightsQuerySchema = z.object({
  months: z.coerce
    .number()
    .int()
    .refine((m) => [6, 12].includes(m), 'use 6 ou 12')
    .default(6),
});

/** Faixas do intervalo entre visitas, em dias (`to: null` = sem limite). */
const INTERVAL_BUCKETS: Array<{ from: number; to: number | null }> = [
  { from: 1, to: 7 },
  { from: 8, to: 15 },
  { from: 16, to: 30 },
  { from: 31, to: 60 },
  { from: 61, to: null },
];

/** "AAAA-MM" + n meses. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/**
 * Números do painel num intervalo [from, to): clientes novos, selos (já descontados os estornos), lançamentos
 * e recompensas. Sem `to`, vai até agora. É a mesma conta do mês corrente e do período de comparação.
 */
export async function periodFigures(prisma: PrismaService, tenantId: string, from: Date, to?: Date) {
  const range = { gte: from, ...(to ? { lt: to } : {}) };
  const [firstCards, credits, reversedCredits, entries, rewardsUnlocked, rewardsRedeemed] = await Promise.all([
    // Um cliente pode ter cartão em mais de um programa: vale o primeiro.
    prisma.membership.groupBy({ by: ['customerId'], where: { tenantId }, _min: { createdAt: true } }),
    prisma.ledgerEntry.aggregate({ where: { tenantId, type: 'CREDITO', createdAt: range }, _sum: { quantity: true } }),
    prisma.ledgerEntry.aggregate({ where: { tenantId, type: 'ESTORNO_CREDITO', createdAt: range }, _sum: { quantity: true } }),
    prisma.ledgerEntry.count({ where: { tenantId, type: 'CREDITO', createdAt: range, reversedBy: { is: null } } }),
    prisma.reward.count({ where: { tenantId, createdAt: range, status: { not: 'ESTORNADA' } } }),
    prisma.reward.count({ where: { tenantId, status: 'RESGATADA', redeemedAt: range } }),
  ]);
  return {
    members: firstCards.length,
    newMembers: firstCards.filter((c) => c._min.createdAt && c._min.createdAt >= from && (!to || c._min.createdAt < to)).length,
    stamps: (credits._sum.quantity ?? 0) + (reversedCredits._sum.quantity ?? 0),
    entries,
    rewardsUnlocked,
    rewardsRedeemed,
  };
}

/**
 * Indicadores de retorno (Profissional e Rede), calculados na hora a partir dos lançamentos.
 * Visita = um dia (no fuso da instância) em que o cliente teve pelo menos um crédito não estornado:
 * dois lançamentos na mesma compra contam uma visita só.
 */
@Injectable()
export class InsightsService {
  constructor(private readonly prisma: PrismaService) {}

  async insights(ctx: AdminCtx, q: z.infer<typeof insightsQuerySchema>) {
    const { plan } = await effectivePlan(this.prisma, ctx.tenantId);
    if (!plan.reports) {
      throw planFeatureError('Os indicadores de retorno estão disponíveis a partir do plano Profissional.');
    }
    const t = ctx.tenantId;
    const now = new Date();
    const month = localDay(now).slice(0, 7);
    const previousMonth = shiftMonth(month, -1);
    const firstMonth = shiftMonth(month, -(q.months - 1));
    const firstDay = `${firstMonth}-01`;
    const curStart = localToUtc(`${month}-01`);
    const prevStart = localToUtc(`${previousMonth}-01`);
    // Mês em andamento compara com o mesmo trecho do mês anterior (mesmo tempo decorrido), não com o mês inteiro.
    const prevEnd = new Date(Math.min(prevStart.getTime() + (now.getTime() - curStart.getTime()), curStart.getTime()));

    // `at` = primeiro lançamento do dia, para cortar o período de comparação no mesmo horário.
    const visits = Prisma.sql`
      SELECT m.customer_id, (e.created_at AT TIME ZONE ${timeZone()}::text)::date AS day, MIN(e.created_at) AS at
      FROM ledger_entries e JOIN memberships m ON m.id = e.membership_id
      WHERE e.tenant_id = ${t}::uuid AND e.type = 'CREDITO'
        AND NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.reverses_entry_id = e.id)
      GROUP BY 1, 2`;
    const withFirst = Prisma.sql`WITH v AS (${visits}), f AS (SELECT customer_id, MIN(day) AS first_day FROM v GROUP BY 1)`;

    const [monthly, [cmp], [gaps], current, previous] = await Promise.all([
      // Cliente novo = a primeira visita dele no estabelecimento foi naquele mês; recorrente = já tinha vindo antes.
      this.prisma.$queryRaw<{ month: string; visits: bigint; customers: bigint; newCustomers: bigint }[]>`
        ${withFirst}
        SELECT to_char(v.day, 'YYYY-MM') AS month, COUNT(*) AS visits, COUNT(DISTINCT v.customer_id) AS customers,
          COUNT(DISTINCT v.customer_id) FILTER (WHERE to_char(f.first_day, 'YYYY-MM') = to_char(v.day, 'YYYY-MM')) AS "newCustomers"
        FROM v JOIN f USING (customer_id)
        WHERE v.day >= ${firstDay}::date
        GROUP BY 1`,
      this.prisma.$queryRaw<Record<'curVisits' | 'curCustomers' | 'curNew' | 'prevVisits' | 'prevCustomers' | 'prevNew', bigint>[]>`
        ${withFirst}
        SELECT
          COUNT(*) FILTER (WHERE v.at >= ${curStart}) AS "curVisits",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at >= ${curStart}) AS "curCustomers",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at >= ${curStart} AND f.first_day >= ${`${month}-01`}::date) AS "curNew",
          COUNT(*) FILTER (WHERE v.at < ${prevEnd}) AS "prevVisits",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at < ${prevEnd}) AS "prevCustomers",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at < ${prevEnd} AND f.first_day >= ${`${previousMonth}-01`}::date) AS "prevNew"
        FROM v JOIN f USING (customer_id)
        WHERE v.at >= ${prevStart}`,
      // Dias entre uma visita e a seguinte do mesmo cliente, para os retornos que aconteceram no período.
      this.prisma.$queryRaw<{ median: number | null; returns: bigint; customers: bigint; b0: bigint; b1: bigint; b2: bigint; b3: bigint; b4: bigint }[]>`
        WITH v AS (${visits}), g AS (
          SELECT customer_id, day, day - LAG(day) OVER (PARTITION BY customer_id ORDER BY day) AS gap FROM v
        )
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) AS median,
          COUNT(*) AS returns, COUNT(DISTINCT customer_id) AS customers,
          COUNT(*) FILTER (WHERE gap <= 7) AS b0,
          COUNT(*) FILTER (WHERE gap BETWEEN 8 AND 15) AS b1,
          COUNT(*) FILTER (WHERE gap BETWEEN 16 AND 30) AS b2,
          COUNT(*) FILTER (WHERE gap BETWEEN 31 AND 60) AS b3,
          COUNT(*) FILTER (WHERE gap > 60) AS b4
        FROM g WHERE gap IS NOT NULL AND day >= ${firstDay}::date`,
      periodFigures(this.prisma, t, curStart),
      periodFigures(this.prisma, t, prevStart, prevEnd),
    ]);

    const byMonth = new Map(monthly.map((r) => [r.month, r]));
    const series = Array.from({ length: q.months }, (_, i) => {
      const key = shiftMonth(firstMonth, i);
      const r = byMonth.get(key);
      const customers = Number(r?.customers ?? 0);
      const newCustomers = Number(r?.newCustomers ?? 0);
      return { month: key, visits: Number(r?.visits ?? 0), customers, newCustomers, returningCustomers: customers - newCustomers };
    });
    const side = (f: Awaited<ReturnType<typeof periodFigures>>, visitsN: bigint, customersN: bigint, newN: bigint) => ({
      newMembers: f.newMembers,
      stamps: f.stamps,
      entries: f.entries,
      rewardsUnlocked: f.rewardsUnlocked,
      rewardsRedeemed: f.rewardsRedeemed,
      visits: Number(visitsN),
      customers: Number(customersN),
      newCustomers: Number(newN),
      returningCustomers: Number(customersN) - Number(newN),
    });
    const counts = [gaps.b0, gaps.b1, gaps.b2, gaps.b3, gaps.b4];

    return {
      months: q.months,
      currentMonth: month,
      series,
      /** Mês corrente até agora contra o mesmo trecho do mês anterior. */
      comparison: {
        previousMonth,
        current: side(current, cmp.curVisits, cmp.curCustomers, cmp.curNew),
        previous: side(previous, cmp.prevVisits, cmp.prevCustomers, cmp.prevNew),
      },
      interval: {
        /** Metade dos retornos acontece em até N dias; null = ninguém voltou no período. */
        medianDays: gaps.median === null ? null : Math.round(gaps.median),
        returns: Number(gaps.returns),
        customers: Number(gaps.customers),
        buckets: INTERVAL_BUCKETS.map((b, i) => ({ ...b, count: Number(counts[i]) })),
      },
    };
  }
}
