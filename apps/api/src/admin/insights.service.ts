import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { badRequest, notFound } from '../common/errors';
import { addDays, localDay, localToUtc, timeZone } from '../common/time';
import { effectivePlan, planFeatureError } from '../plans/plans';
import { POINTS_REDEEM_WHERE, VISIT_SQL, VISIT_WHERE } from '../loyalty/points';
import { PrismaService } from '../prisma/prisma.service';
import type { AdminCtx } from './admin.service';

/** Mês dos números do painel ("AAAA-MM"); sem ele, o mês corrente. */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'use AAAA-MM');
/** Unidade opcional: sem ela, o estabelecimento inteiro. */
const storeIdSchema = z.string().uuid().optional();
export const dashboardQuerySchema = z.object({ month: monthSchema.optional(), storeId: storeIdSchema });

/** Até quantos meses para trás o painel deixa escolher. */
export const MAX_MONTHS_BACK = 24;

/**
 * Período de um mês do painel e o de comparação. O mês em andamento vai até agora e compara com o mesmo tempo
 * decorrido do mês anterior (não com o mês inteiro); um mês fechado compara com o anterior inteiro.
 */
export function monthPeriod(month: string | undefined, now = new Date()) {
  const currentMonth = localDay(now).slice(0, 7);
  const m = month ?? currentMonth;
  const oldest = shiftMonth(currentMonth, -MAX_MONTHS_BACK);
  if (m > currentMonth || m < oldest) throw badRequest('INVALID_MONTH', `Escolha um mês entre ${oldest} e ${currentMonth}.`);
  const partial = m === currentMonth;
  const previousMonth = shiftMonth(m, -1);
  const start = localToUtc(`${m}-01`);
  const end = partial ? now : localToUtc(`${shiftMonth(m, 1)}-01`);
  const prevStart = localToUtc(`${previousMonth}-01`);
  const prevEnd = partial ? new Date(Math.min(prevStart.getTime() + (now.getTime() - start.getTime()), start.getTime())) : start;
  return { month: m, currentMonth, previousMonth, partial, start, end, prevStart, prevEnd };
}

export const insightsQuerySchema = z.object({
  month: monthSchema.optional(),
  storeId: storeIdSchema,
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
  { from: 61, to: 90 },
  { from: 91, to: 180 },
  { from: 181, to: null },
];

/** Efeito das notificações: janela, em dias, para contar quem veio depois de receber; e quantas aparecem. */
const ANNOUNCEMENT_WINDOW_DAYS = 7;
const ANNOUNCEMENTS_SHOWN = 8;

/**
 * Cliente em risco: pelo menos RISK_MIN_VISITS visitas e sem aparecer há mais de RISK_FACTOR × o intervalo habitual
 * dele (mediana), com piso de RISK_MIN_DAYS. Depois de RISK_MAX_DAYS deixa de ser "em risco": já é cliente inativo.
 */
const RISK_MIN_VISITS = 3;
const RISK_FACTOR = 2;
const RISK_MIN_DAYS = 7;
const RISK_MAX_DAYS = 180;
const RISK_SHOWN = 8;

/** "AAAA-MM" + n meses. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** A unidade existe e é do estabelecimento (sem unidade, não confere nada). */
export async function assertStore(prisma: PrismaService, tenantId: string, storeId: string | undefined) {
  if (storeId && !(await prisma.store.count({ where: { id: storeId, tenantId } }))) throw notFound('Unidade não encontrada.', 'STORE_NOT_FOUND');
}

/** Recompensa (`rw`) liberada na unidade: a unidade é a do lançamento que a liberou. */
export function unlockedAt(storeId: string | undefined): Prisma.Sql {
  if (!storeId) return Prisma.empty;
  return Prisma.sql`AND EXISTS (SELECT 1 FROM ledger_entries u WHERE u.id = rw.unlocked_entry_id AND u.store_id = ${storeId}::uuid)`;
}

/**
 * Números do painel num intervalo [from, to): clientes novos, selos (já descontados os estornos), lançamentos
 *
 * Com `storeId`, tudo é da unidade: os lançamentos feitos nela, as recompensas liberadas (ou resgatadas) nela e os
 * clientes dela (cadastro nela ou algum lançamento nela, como nas notificações por unidade). O cliente passa a ser
 * da unidade na data do cadastro nela ou do primeiro lançamento nela, o que vier antes.
 */
export async function periodFigures(prisma: PrismaService, tenantId: string, from: Date, to?: Date, storeId?: string) {
  const range = { gte: from, ...(to ? { lt: to } : {}) };
  const store = storeId ? { storeId } : {};
  const [since, credits, reversedCredits, entries, rewardsUnlocked, rewardsRedeemed, pointsRedeemed] = await Promise.all([
    storeId
      ? prisma.$queryRaw<{ at: Date }[]>`
          SELECT MIN(x.at) AS at FROM (
            SELECT m.customer_id, m.created_at AS at FROM memberships m WHERE m.tenant_id = ${tenantId}::uuid AND m.signup_store_id = ${storeId}::uuid
            UNION ALL
            SELECT m.customer_id, e.created_at FROM ledger_entries e JOIN memberships m ON m.id = e.membership_id
            WHERE e.tenant_id = ${tenantId}::uuid AND e.store_id = ${storeId}::uuid
          ) x GROUP BY x.customer_id`.then((rows) => rows.map((r) => r.at))
      : // Um cliente pode ter cartão em mais de um programa: vale o primeiro.
        prisma.membership
          .groupBy({ by: ['customerId'], where: { tenantId }, _min: { createdAt: true } })
          .then((rows) => rows.map((r) => r._min.createdAt).filter((d): d is Date => !!d)),
    prisma.ledgerEntry.aggregate({ where: { tenantId, ...store, type: 'CREDITO', createdAt: range }, _sum: { quantity: true } }),
    prisma.ledgerEntry.aggregate({ where: { tenantId, ...store, type: 'ESTORNO_CREDITO', createdAt: range }, _sum: { quantity: true } }),
    prisma.ledgerEntry.count({ where: { tenantId, ...store, ...VISIT_WHERE, createdAt: range, reversedBy: { is: null } } }),
    storeId
      ? prisma.$queryRaw<{ n: bigint }[]>`
          SELECT COUNT(*) AS n FROM rewards rw
          WHERE rw.tenant_id = ${tenantId}::uuid AND rw.status <> 'ESTORNADA' AND rw.created_at >= ${from}
            ${to ? Prisma.sql`AND rw.created_at < ${to}` : Prisma.empty} ${unlockedAt(storeId)}`.then(([r]) => Number(r.n))
      : prisma.reward.count({ where: { tenantId, createdAt: range, status: { not: 'ESTORNADA' } } }),
    prisma.reward.count({ where: { tenantId, status: 'RESGATADA', redeemedAt: range, ...(storeId ? { redeemedStoreId: storeId } : {}) } }),
    prisma.ledgerEntry.count({ where: { tenantId, ...store, ...POINTS_REDEEM_WHERE, createdAt: range } }),
  ]);
  return {
    // Clientes com cartão até o fim do intervalo.
    members: to ? since.filter((d) => d < to).length : since.length,
    newMembers: since.filter((d) => d >= from && (!to || d < to)).length,
    stamps: (credits._sum.quantity ?? 0) + (reversedCredits._sum.quantity ?? 0),
    entries,
    rewardsUnlocked,
    // Recompensas resgatadas e compras abatidas com pontos.
    rewardsRedeemed: rewardsRedeemed + pointsRedeemed,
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
    // Com unidade, tudo é dela: visita é um dia com lançamento nela e cliente novo é quem veio nela pela primeira vez.
    const store = q.storeId;
    await assertStore(this.prisma, t, store);
    const atStore = store ? Prisma.sql`AND e.store_id = ${store}::uuid` : Prisma.empty;
    // Clientes da unidade (cadastro nela ou algum lançamento nela), como nas notificações por unidade.
    const ofStore = store
      ? Prisma.sql`AND n.customer_id IN (
          SELECT m2.customer_id FROM memberships m2
          WHERE m2.tenant_id = ${t}::uuid AND (m2.signup_store_id = ${store}::uuid
            OR EXISTS (SELECT 1 FROM ledger_entries l WHERE l.store_id = ${store}::uuid AND l.membership_id = m2.id)))`
      : Prisma.empty;
    // Os números do mês seguem o mês escolhido; os gráficos vão sempre até o mês corrente.
    const { month, currentMonth, previousMonth, partial, start: curStart, end: curEnd, prevStart, prevEnd } = monthPeriod(q.month);
    const firstMonth = shiftMonth(currentMonth, -(q.months - 1));
    const firstDay = `${firstMonth}-01`;

    // `at` = primeiro lançamento do dia, para cortar o período de comparação no mesmo horário.
    const visits = Prisma.sql`
      SELECT m.customer_id, (e.created_at AT TIME ZONE ${timeZone()}::text)::date AS day, MIN(e.created_at) AS at
      FROM ledger_entries e JOIN memberships m ON m.id = e.membership_id
      WHERE e.tenant_id = ${t}::uuid AND ${VISIT_SQL} ${atStore}
        AND NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.reverses_entry_id = e.id)
      GROUP BY 1, 2`;
    const withFirst = Prisma.sql`WITH v AS (${visits}), f AS (SELECT customer_id, MIN(day) AS first_day FROM v GROUP BY 1)`;

    const [monthly, [cmp], [gaps], current, previous] = await Promise.all([
      // Cliente novo = a primeira visita dele no estabelecimento (ou na unidade do filtro) foi naquele mês; recorrente = já tinha vindo antes.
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
          COUNT(*) FILTER (WHERE v.at >= ${curStart} AND v.at < ${curEnd}) AS "curVisits",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at >= ${curStart} AND v.at < ${curEnd}) AS "curCustomers",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at >= ${curStart} AND v.at < ${curEnd} AND f.first_day >= ${`${month}-01`}::date) AS "curNew",
          COUNT(*) FILTER (WHERE v.at < ${prevEnd}) AS "prevVisits",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at < ${prevEnd}) AS "prevCustomers",
          COUNT(DISTINCT v.customer_id) FILTER (WHERE v.at < ${prevEnd} AND f.first_day >= ${`${previousMonth}-01`}::date) AS "prevNew"
        FROM v JOIN f USING (customer_id)
        WHERE v.at >= ${prevStart}`,
      // Dias entre uma visita e a seguinte do mesmo cliente, para os retornos que aconteceram no período.
      this.prisma.$queryRaw<{ median: number | null; returns: bigint; customers: bigint; b0: bigint; b1: bigint; b2: bigint; b3: bigint; b4: bigint; b5: bigint; b6: bigint }[]>`
        WITH v AS (${visits}), g AS (
          SELECT customer_id, day, day - LAG(day) OVER (PARTITION BY customer_id ORDER BY day) AS gap FROM v
        )
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) AS median,
          COUNT(*) AS returns, COUNT(DISTINCT customer_id) AS customers,
          COUNT(*) FILTER (WHERE gap <= 7) AS b0,
          COUNT(*) FILTER (WHERE gap BETWEEN 8 AND 15) AS b1,
          COUNT(*) FILTER (WHERE gap BETWEEN 16 AND 30) AS b2,
          COUNT(*) FILTER (WHERE gap BETWEEN 31 AND 60) AS b3,
          COUNT(*) FILTER (WHERE gap BETWEEN 61 AND 90) AS b4,
          COUNT(*) FILTER (WHERE gap BETWEEN 91 AND 180) AS b5,
          COUNT(*) FILTER (WHERE gap > 180) AS b6
        FROM g WHERE gap IS NOT NULL AND day >= ${firstDay}::date`,
      periodFigures(this.prisma, t, curStart, partial ? undefined : curEnd, store),
      periodFigures(this.prisma, t, prevStart, prevEnd, store),
    ]);

    const tz = timeZone();
    const firstStart = localToUtc(firstDay);
    const [cohortRows, [freq], heat, unlockedRows, redeemedRows, [rewardTimes]] = await Promise.all([
      // Dos clientes que fizeram a primeira visita em cada mês, quantos voltaram em até 30 e em até 60 dias.
      this.prisma.$queryRaw<{ month: string; customers: bigint; r30: bigint; r60: bigint }[]>`
        ${withFirst}, s AS (
          SELECT v.customer_id, MIN(v.day) AS second_day FROM v JOIN f USING (customer_id) WHERE v.day > f.first_day GROUP BY 1
        )
        SELECT to_char(f.first_day, 'YYYY-MM') AS month, COUNT(*) AS customers,
          COUNT(*) FILTER (WHERE s.second_day - f.first_day <= 30) AS r30,
          COUNT(*) FILTER (WHERE s.second_day - f.first_day <= 60) AS r60
        FROM f LEFT JOIN s USING (customer_id)
        WHERE f.first_day >= ${firstDay}::date
        GROUP BY 1`,
      // Quantas vezes cada cliente veio no mês escolhido.
      this.prisma.$queryRaw<{ once: bigint; few: bigint; many: bigint }[]>`
        WITH v AS (${visits}), c AS (SELECT customer_id, COUNT(*) AS n FROM v WHERE to_char(day, 'YYYY-MM') = ${month} GROUP BY 1)
        SELECT COUNT(*) FILTER (WHERE n = 1) AS once, COUNT(*) FILTER (WHERE n BETWEEN 2 AND 3) AS few, COUNT(*) FILTER (WHERE n >= 4) AS many FROM c`,
      // Movimento por dia da semana (ISO: 1 = segunda) e hora, pelo primeiro lançamento de cada visita.
      this.prisma.$queryRaw<{ weekday: number; hour: number; visits: bigint }[]>`
        WITH v AS (${visits})
        SELECT EXTRACT(ISODOW FROM v.at AT TIME ZONE ${tz}::text)::int AS weekday, EXTRACT(HOUR FROM v.at AT TIME ZONE ${tz}::text)::int AS hour, COUNT(*) AS visits
        FROM v WHERE v.day >= ${firstDay}::date
        GROUP BY 1, 2`,
      this.prisma.$queryRaw<{ month: string; n: bigint }[]>`
        SELECT to_char(created_at AT TIME ZONE ${tz}::text, 'YYYY-MM') AS month, COUNT(*) AS n
        FROM rewards rw WHERE rw.tenant_id = ${t}::uuid AND rw.status <> 'ESTORNADA' AND rw.created_at >= ${firstStart} ${unlockedAt(store)}
        GROUP BY 1`,
      this.prisma.$queryRaw<{ month: string; n: bigint }[]>`
        SELECT to_char(x.at AT TIME ZONE ${tz}::text, 'YYYY-MM') AS month, COUNT(*) AS n FROM (
          SELECT redeemed_at AS at FROM rewards WHERE tenant_id = ${t}::uuid AND status = 'RESGATADA' AND redeemed_at >= ${firstStart}
            ${store ? Prisma.sql`AND redeemed_store_id = ${store}::uuid` : Prisma.empty}
          UNION ALL
          SELECT e.created_at FROM ledger_entries e
          WHERE e.tenant_id = ${t}::uuid AND e.type = 'RESGATE' AND e.discount_cents IS NOT NULL AND e.created_at >= ${firstStart} ${atStore}
            AND NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.reverses_entry_id = e.id)
        ) x GROUP BY 1`,
      // Tempo para completar um cartão: da recompensa anterior do mesmo cartão (ou da primeira visita) até a liberação.
      this.prisma.$queryRaw<{ complete: number | null; redeem: number | null; unlocked: bigint; redeemedOfUnlocked: bigint }[]>`
        WITH r AS (
          SELECT rw.created_at, rw.redeemed_at, rw.status, (true ${unlockedAt(store)}) AS here,
            COALESCE(LAG(rw.created_at) OVER (PARTITION BY rw.membership_id ORDER BY rw.created_at), m.first_visit_at, m.created_at) AS started
          FROM rewards rw JOIN memberships m ON m.id = rw.membership_id
          WHERE rw.tenant_id = ${t}::uuid AND rw.status <> 'ESTORNADA'
        )
        SELECT
          percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (created_at - started)) / 86400) FILTER (WHERE created_at >= ${firstStart}) AS complete,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (redeemed_at - created_at)) / 86400)
            FILTER (WHERE status = 'RESGATADA' AND redeemed_at >= ${firstStart}) AS redeem,
          COUNT(*) FILTER (WHERE created_at >= ${firstStart}) AS unlocked,
          COUNT(*) FILTER (WHERE created_at >= ${firstStart} AND status = 'RESGATADA') AS "redeemedOfUnlocked"
        FROM r WHERE here`,
    ]);

    const today = localDay();
    const notReversed = Prisma.sql`NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.reverses_entry_id = e.id)`;
    const [valuePrograms, spendRows, announcementRows, riskRows] = await Promise.all([
      this.prisma.loyaltyProgram.count({ where: { tenantId: t, kind: { in: ['VALOR', 'PONTOS'] } } }),
      // Programas por valor e por pontos: compras (créditos com valor, não estornados) por mês.
      this.prisma.$queryRaw<{ month: string; amount: bigint; purchases: bigint }[]>`
        SELECT to_char(e.created_at AT TIME ZONE ${tz}::text, 'YYYY-MM') AS month, SUM(e.amount_cents) AS amount, COUNT(*) AS purchases
        FROM ledger_entries e
        WHERE e.tenant_id = ${t}::uuid AND e.type = 'CREDITO' AND e.amount_cents IS NOT NULL AND e.created_at >= ${firstStart} ${atStore} AND ${notReversed}
        GROUP BY 1`,
      // Dos clientes que receberam cada notificação, quantos tiveram um lançamento nos 7 dias seguintes.
      // Com unidade: as notificações gerais e as dela, contando só os clientes dela e os lançamentos nela.
      this.prisma.$queryRaw<{ id: string; title: string; createdAt: Date; recipients: number; came: bigint }[]>`
        SELECT a.id, a.title, a.created_at AS "createdAt",
          ${store ? Prisma.sql`(SELECT COUNT(DISTINCT n.customer_id) FROM notifications n WHERE n.announcement_id = a.id ${ofStore})::int` : Prisma.sql`a.recipients`} AS recipients,
          (SELECT COUNT(DISTINCT n.customer_id) FROM notifications n
            WHERE n.announcement_id = a.id ${ofStore} AND EXISTS (
              SELECT 1 FROM ledger_entries e JOIN memberships m ON m.id = e.membership_id
              WHERE e.tenant_id = a.tenant_id AND m.customer_id = n.customer_id AND e.type = 'CREDITO'
                AND e.created_at > a.created_at AND e.created_at <= a.created_at + interval '${Prisma.raw(String(ANNOUNCEMENT_WINDOW_DAYS))} days' ${atStore}
                AND ${notReversed})) AS came
        FROM announcements a
        WHERE a.tenant_id = ${t}::uuid AND a.created_at >= ${firstStart}
          ${store ? Prisma.sql`AND (a.store_id IS NULL OR a.store_id = ${store}::uuid)` : Prisma.empty}
        ORDER BY a.created_at DESC
        LIMIT ${ANNOUNCEMENTS_SHOWN}`,
      // Em risco: já veio pelo menos 3 vezes e está há mais que o dobro do próprio intervalo habitual sem aparecer.
      this.prisma.$queryRaw<{ total: bigint; customerId: string; membershipId: string; name: string; visits: bigint; usual: number; since: number; lastDay: Date }[]>`
        WITH v AS (${visits}),
        g AS (SELECT customer_id, day, day - LAG(day) OVER (PARTITION BY customer_id ORDER BY day) AS gap FROM v),
        st AS (
          SELECT customer_id, MAX(day) AS last_day, COUNT(*) AS visits, percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) AS usual
          FROM g GROUP BY 1 HAVING COUNT(*) >= ${RISK_MIN_VISITS}
        )
        SELECT COUNT(*) OVER () AS total, c.id AS "customerId", c.name, st.visits, st.usual, (${today}::date - st.last_day) AS since, st.last_day AS "lastDay",
          (SELECT m.id FROM memberships m WHERE m.tenant_id = ${t}::uuid AND m.customer_id = c.id ORDER BY m.last_visit_at DESC NULLS LAST LIMIT 1) AS "membershipId"
        FROM st JOIN customers c ON c.id = st.customer_id AND c.status = 'ACTIVE'
        WHERE (${today}::date - st.last_day) > GREATEST(${RISK_FACTOR} * st.usual, ${RISK_MIN_DAYS})
          AND (${today}::date - st.last_day) <= ${RISK_MAX_DAYS}
        ORDER BY st.last_day DESC, st.visits DESC, c.id
        LIMIT ${RISK_SHOWN}`,
    ]);
    const spendBy = new Map(spendRows.map((r) => [r.month, r]));
    const windowMs = ANNOUNCEMENT_WINDOW_DAYS * 86_400_000;

    // Só fecha a conta de "voltou em N dias" o mês em que todos já tiveram N dias para voltar.
    const closed = (m: string, days: number) => addDays(`${shiftMonth(m, 1)}-01`, days - 1) < today;
    const cohortBy = new Map(cohortRows.map((r) => [r.month, r]));
    const unlockedBy = new Map(unlockedRows.map((r) => [r.month, Number(r.n)]));
    const redeemedBy = new Map(redeemedRows.map((r) => [r.month, Number(r.n)]));
    const monthKeys = Array.from({ length: q.months }, (_, i) => shiftMonth(firstMonth, i));
    const days = (v: number | null) => (v === null ? null : Math.max(0, Math.round(Number(v))));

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
    const counts = [gaps.b0, gaps.b1, gaps.b2, gaps.b3, gaps.b4, gaps.b5, gaps.b6];

    return {
      months: q.months,
      /** Unidade do filtro; null = o estabelecimento inteiro. */
      storeId: store ?? null,
      currentMonth,
      series,
      /** Mês escolhido contra o anterior; `partial` = mês em andamento, comparado com o mesmo trecho do anterior. */
      comparison: {
        month,
        partial,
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
      /**
       * Retorno depois da primeira visita, por mês de entrada. `closed30`/`closed60` = todos os clientes do mês
       * já tiveram 30/60 dias para voltar; antes disso o número ainda pode subir.
       */
      cohorts: monthKeys.map((m) => {
        const r = cohortBy.get(m);
        return {
          month: m,
          customers: Number(r?.customers ?? 0),
          returned30: Number(r?.r30 ?? 0),
          returned60: Number(r?.r60 ?? 0),
          closed30: closed(m, 30),
          closed60: closed(m, 60),
        };
      }),
      /** Clientes do mês escolhido por número de visitas no mês: 1, 2 a 3, 4 ou mais. */
      frequency: { month, once: Number(freq.once), few: Number(freq.few), many: Number(freq.many) },
      rewards: {
        series: monthKeys.map((m) => ({ month: m, unlocked: unlockedBy.get(m) ?? 0, redeemed: redeemedBy.get(m) ?? 0 })),
        /** Medianas, em dias; null = sem recompensa no período. */
        daysToComplete: days(rewardTimes.complete),
        daysToRedeem: days(rewardTimes.redeem),
        /** Das recompensas liberadas no período, quantas já foram resgatadas. */
        unlocked: Number(rewardTimes.unlocked),
        redeemedOfUnlocked: Number(rewardTimes.redeemedOfUnlocked),
      },
      /** Visitas por dia da semana (1 = segunda … 7 = domingo) e hora, no período dos gráficos. Só as combinações com visita. */
      heatmap: heat.map((h) => ({ weekday: h.weekday, hour: h.hour, visits: Number(h.visits) })),
      /** Compras do programa por valor, por mês; null = o estabelecimento não tem programa por valor. */
      spend: valuePrograms
        ? monthKeys.map((m) => ({ month: m, amountCents: Number(spendBy.get(m)?.amount ?? 0), purchases: Number(spendBy.get(m)?.purchases ?? 0) }))
        : null,
      /**
       * Últimas notificações do período: dos que receberam, quantos vieram nos dias seguintes (`windowDays`).
       * `closed` = a janela já passou. Vir depois do aviso não prova que foi por causa dele.
       */
      announcements: {
        windowDays: ANNOUNCEMENT_WINDOW_DAYS,
        items: announcementRows
          // Com unidade, fica de fora a notificação que nenhum cliente dela recebeu.
          .filter((a) => !store || a.recipients > 0)
          .map((a) => ({
            id: a.id,
            title: a.title,
            sentAt: a.createdAt,
            recipients: a.recipients,
            came: Number(a.came),
            closed: a.createdAt.getTime() + windowMs <= Date.now(),
          })),
      },
      /** Clientes que passaram do dobro do próprio intervalo habitual (os que sumiram há menos tempo primeiro, que são os mais fáceis de trazer de volta; `total` conta todos). */
      atRisk: {
        total: Number(riskRows[0]?.total ?? 0),
        maxDays: RISK_MAX_DAYS,
        items: riskRows.map((r) => ({
          membershipId: r.membershipId,
          name: r.name,
          visits: Number(r.visits),
          usualDays: Math.round(Number(r.usual)),
          daysSince: Number(r.since),
        })),
      },
    };
  }
}
