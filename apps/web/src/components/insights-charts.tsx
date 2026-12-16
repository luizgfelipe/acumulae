'use client';

import { ComponentProps, ReactNode, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card } from '@/components/ui';
import { Insights, InsightsMonth, bucketLabel, bucketShort, monthLong, monthName, monthTick, sharePct } from '@/lib/insights';
import Link from 'next/link';
import { WEEKDAYS, formatMoney, formatShortDate, plural } from '@/lib/format';
import { LOCALE, tr } from '@/lib/region';

/**
 * Gráficos dos indicadores de retorno. Fica num arquivo à parte para a biblioteca de gráficos só ser baixada
 * por quem tem o recurso (a tela carrega este componente sob demanda).
 * As cores vêm de variáveis CSS (globals.css), então acompanham o tema claro/escuro sem redesenhar.
 */
const SERIES = {
  returning: { label: 'Recorrentes', color: 'var(--color-chart-returning)', swatch: 'bg-chart-returning' },
  fresh: { label: 'Novos', color: 'var(--color-chart-new)', swatch: 'bg-chart-new' },
};

const AXIS_TICK = { fill: 'var(--color-stone-500)', fontSize: 12 };
const BAR_WIDTH = 24;
const n = (v: number) => v.toLocaleString(LOCALE);

type BarShape = ComponentProps<typeof Rectangle> & { payload?: InsightsMonth };

/** Segmento da coluna empilhada: 2px de respiro entre as partes e só o topo da coluna arredondado. */
function Segment({ top, ...p }: BarShape & { top: boolean }) {
  return <Rectangle {...p} radius={top ? [4, 4, 0, 0] : 0} stroke="var(--color-surface)" strokeWidth={2} />;
}

function TooltipBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-surface px-3 py-2 text-sm shadow-md">
      <p className="mb-1 font-semibold text-stone-900 first-letter:uppercase">{title}</p>
      {children}
    </div>
  );
}

function TooltipRow({ swatch, label, value }: { swatch?: string; label: string; value: string }) {
  return (
    <p className="flex items-center gap-2 text-stone-600">
      {swatch && <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${swatch}`} aria-hidden />}
      <span className="flex-1">{label}</span>
      <span className="font-semibold tabular-nums text-stone-900">{value}</span>
    </p>
  );
}

interface TipProps<T> {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: T }>;
}

function NumbersTable({ head, rows }: { head: string[]; rows: Array<Array<string | number>> }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="w-fit text-xs font-medium text-accent-600">Ver os números</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-stone-500">
            <tr>
              {head.map((h, i) => (
                <th key={h} className={`py-1 font-medium ${i ? 'text-right' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((r) => (
              <tr key={r[0]}>
                {r.map((c, i) => (
                  <td key={i} className={`py-1 ${i ? 'text-right tabular-nums' : 'first-letter:uppercase'}`}>
                    {typeof c === 'number' ? n(c) : c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ChartCard({ title, subtitle, legend, wide, children }: { title: string; subtitle: string; legend?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <Card className={`p-4 sm:p-5 ${wide ? 'lg:col-span-2' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h3 className="font-semibold text-stone-900">{title}</h3>
          <p className="text-xs text-stone-500">{subtitle}</p>
        </div>
        {legend}
      </div>
      {children}
    </Card>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="grid h-64 place-items-center px-6 text-center text-sm text-stone-500">{children}</p>;
}

export default function InsightsCharts({ data }: { data: Insights }) {
  // Sem animação para quem pediu menos movimento no aparelho.
  const [animate] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const { series, interval, currentMonth } = data;
  const hasVisits = series.some((m) => m.customers > 0);
  const buckets = interval.buckets.map((b) => {
    const share = sharePct(b.count, interval.returns) ?? 0;
    return { label: bucketLabel(b), short: bucketShort(b), count: b.count, share, shareLabel: `${share}%` };
  });

  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
      <ChartCard
        title="Clientes novos e recorrentes"
        subtitle={`Clientes com visita em cada mês. ${cap(monthName(currentMonth))} ainda está em andamento.`}
        legend={
          <ul className="flex gap-4 text-xs text-stone-600">
            {[SERIES.returning, SERIES.fresh].map((s) => (
              <li key={s.label} className="flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-sm ${s.swatch}`} aria-hidden />
                {s.label}
              </li>
            ))}
          </ul>
        }
      >
        {hasVisits ? (
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-stone-200)" />
                <XAxis dataKey="month" tickFormatter={monthTick} tickLine={false} axisLine={{ stroke: 'var(--color-stone-300)' }} tick={AXIS_TICK} minTickGap={4} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS_TICK} width={36} tickFormatter={n} />
                <Tooltip cursor={{ fill: 'var(--color-stone-100)' }} content={(p: TipProps<InsightsMonth>) => <MonthTip {...p} />} />
                <Bar
                  dataKey="returningCustomers"
                  name={SERIES.returning.label}
                  stackId="customers"
                  fill={SERIES.returning.color}
                  maxBarSize={BAR_WIDTH}
                  isAnimationActive={animate}
                  shape={(p: BarShape) => <Segment {...p} top={!p.payload?.newCustomers} />}
                />
                <Bar
                  dataKey="newCustomers"
                  name={SERIES.fresh.label}
                  stackId="customers"
                  fill={SERIES.fresh.color}
                  maxBarSize={BAR_WIDTH}
                  isAnimationActive={animate}
                  shape={(p: BarShape) => <Segment {...p} top />}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <Empty>Ainda não há visitas no período. O gráfico aparece depois dos primeiros lançamentos.</Empty>
        )}
        {hasVisits && (
          <NumbersTable
            head={['Mês', 'Novos', 'Recorrentes', 'Clientes', 'Visitas']}
            rows={series.map((m) => [monthLong(m.month), m.newCustomers, m.returningCustomers, m.customers, m.visits])}
          />
        )}
      </ChartCard>

      <ChartCard title="De quanto em quanto tempo o cliente volta" subtitle={`Dias entre uma visita e a seguinte, nos últimos ${data.months} meses.`}>
        {interval.returns > 0 ? (
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={buckets} margin={{ top: 20, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-stone-200)" />
                <XAxis dataKey="short" tickLine={false} axisLine={{ stroke: 'var(--color-stone-300)' }} tick={{ ...AXIS_TICK, fontSize: 11 }} interval={0} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS_TICK} width={36} tickFormatter={n} />
                <Tooltip cursor={{ fill: 'var(--color-stone-100)' }} content={(p: TipProps<(typeof buckets)[number]>) => <BucketTip {...p} />} />
                <Bar dataKey="count" fill={SERIES.returning.color} radius={[4, 4, 0, 0]} maxBarSize={BAR_WIDTH} isAnimationActive={animate}>
                  <LabelList dataKey="shareLabel" position="top" fill="var(--color-stone-600)" fontSize={12} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <Empty>Ninguém voltou ainda neste período. O intervalo aparece quando um cliente fizer a segunda visita.</Empty>
        )}
        {interval.returns > 0 && (
          <NumbersTable head={['Intervalo', 'Retornos', 'Parte']} rows={buckets.map((b) => [b.label, b.count, b.shareLabel])} />
        )}
      </ChartCard>

      <RetentionCard data={data} animate={animate} />
      <FrequencyCard data={data} />
      <RewardsCard data={data} animate={animate} />
      <HeatmapCard data={data} />
      <AtRiskCard data={data} />
      <AnnouncementsCard data={data} />
      {data.spend && <SpendCard data={data} spend={data.spend} animate={animate} />}
    </div>
  );
}

function Legend({ items, line }: { items: Array<{ label: string; swatch: string }>; line?: boolean }) {
  return (
    <ul className="flex gap-4 text-xs text-stone-600">
      {items.map((s) => (
        <li key={s.label} className="flex items-center gap-1.5">
          <span className={`${line ? 'h-0.5 w-3.5 rounded-full' : 'h-2.5 w-2.5 rounded-sm'} ${s.swatch}`} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

const RETURN = {
  d30: { label: 'Em até 30 dias', color: 'var(--color-chart-return30)', swatch: 'bg-chart-return30' },
  d60: { label: 'Em até 60 dias', color: 'var(--color-chart-returning)', swatch: 'bg-chart-returning' },
};

interface CohortRow {
  month: string;
  customers: number;
  returned30: number;
  returned60: number;
  /** % de quem voltou; null enquanto o mês não fechou (ou sem clientes). */
  rate30: number | null;
  rate60: number | null;
  /** % até agora, nos meses que ainda não fecharam. */
  sofar30: number | null;
  sofar60: number | null;
}

/** Dos clientes que entraram em cada mês, quantos voltaram em 30 e em 60 dias. A linha para onde o mês ainda não fechou. */
function RetentionCard({ data, animate }: { data: Insights; animate: boolean }) {
  const rows: CohortRow[] = data.cohorts.map((c) => {
    const p30 = sharePct(c.returned30, c.customers);
    const p60 = sharePct(c.returned60, c.customers);
    return {
      month: c.month,
      customers: c.customers,
      returned30: c.returned30,
      returned60: c.returned60,
      rate30: c.closed30 ? p30 : null,
      rate60: c.closed60 ? p60 : null,
      sofar30: c.closed30 ? null : p30,
      sofar60: c.closed60 ? null : p60,
    };
  });
  const hasData = rows.some((r) => r.rate30 !== null);
  const pct = (v: number | null, sofar: number | null) => (v !== null ? `${v}%` : sofar !== null ? `${sofar}% até agora` : '—');
  const dot = { r: 4, stroke: 'var(--color-surface)', strokeWidth: 2 };

  return (
    <ChartCard
      title="Quem veio a primeira vez e voltou"
      subtitle="Dos clientes que fizeram a primeira visita em cada mês, quantos voltaram. Os meses mais recentes ainda estão em andamento."
      legend={<Legend line items={[RETURN.d60, RETURN.d30]} />}
    >
      {hasData ? (
        <div className="mt-4 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-stone-200)" />
              <XAxis dataKey="month" tickFormatter={monthTick} tickLine={false} axisLine={{ stroke: 'var(--color-stone-300)' }} tick={AXIS_TICK} minTickGap={4} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} tick={AXIS_TICK} width={40} tickFormatter={(v: number) => `${v}%`} />
              <Tooltip cursor={{ stroke: 'var(--color-stone-300)' }} content={(p: TipProps<CohortRow>) => <CohortTip {...p} pct={pct} />} />
              <Line dataKey="rate60" name={RETURN.d60.label} stroke={RETURN.d60.color} strokeWidth={2} dot={{ ...dot, fill: RETURN.d60.color }} activeDot={{ r: 5 }} isAnimationActive={animate} />
              <Line dataKey="rate30" name={RETURN.d30.label} stroke={RETURN.d30.color} strokeWidth={2} dot={{ ...dot, fill: RETURN.d30.color }} activeDot={{ r: 5 }} isAnimationActive={animate} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Empty>Ainda não deu tempo de medir: o número aparece 30 dias depois do fim do primeiro mês com clientes novos.</Empty>
      )}
      {hasData && (
        <NumbersTable
          head={['Mês da 1ª visita', 'Clientes novos', 'Voltaram em 30 dias', 'Voltaram em 60 dias']}
          rows={rows.map((r) => [monthLong(r.month), r.customers, pct(r.rate30, r.sofar30), pct(r.rate60, r.sofar60)])}
        />
      )}
    </ChartCard>
  );
}

function CohortTip({ active, payload, pct }: TipProps<CohortRow> & { pct: (v: number | null, sofar: number | null) => string }) {
  const c = payload?.[0]?.payload;
  if (!active || !c) return null;
  return (
    <TooltipBox title={`1ª visita em ${monthLong(c.month)}`}>
      <TooltipRow label="Clientes novos" value={n(c.customers)} />
      <div className="mt-1 border-t border-stone-200 pt-1">
        <TooltipRow swatch={RETURN.d30.swatch} label="Voltaram em 30 dias" value={`${n(c.returned30)} · ${pct(c.rate30, c.sofar30)}`} />
        <TooltipRow swatch={RETURN.d60.swatch} label="Voltaram em 60 dias" value={`${n(c.returned60)} · ${pct(c.rate60, c.sofar60)}`} />
      </div>
    </TooltipBox>
  );
}

/** Quantas vezes cada cliente veio no mês escolhido no topo da tela. */
function FrequencyCard({ data }: { data: Insights }) {
  const f = data.frequency;
  const total = f.once + f.few + f.many;
  const rows = [
    { label: '1 vez', count: f.once },
    { label: '2 a 3 vezes', count: f.few },
    { label: '4 vezes ou mais', count: f.many },
  ];
  return (
    <ChartCard
      title={`Quantas vezes o cliente veio em ${monthName(f.month)}`}
      subtitle={f.month === data.currentMonth ? 'Clientes do mês pelo número de visitas, até agora. Segue o mês escolhido no topo.' : 'Clientes do mês pelo número de visitas. Segue o mês escolhido no topo.'}
    >
      {total > 0 ? (
        <ul className="mt-6 space-y-5">
          {rows.map((r) => {
            const share = sharePct(r.count, total) ?? 0;
            return (
              <li key={r.label}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-stone-800">{r.label}</span>
                  <span className="tabular-nums text-stone-600">
                    <span className="font-semibold text-stone-900">{share}%</span> · {n(r.count)} {r.count === 1 ? 'cliente' : 'clientes'}
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-stone-100" aria-hidden>
                  {r.count > 0 && <div className="h-2 rounded-full bg-chart-returning" style={{ width: `${Math.max(share, 1)}%` }} />}
                </div>
              </li>
            );
          })}
          <li className="text-xs text-stone-500">
            {n(total)} {total === 1 ? 'cliente veio' : 'clientes vieram'} em {monthName(f.month)}.
          </li>
        </ul>
      ) : (
        <Empty>Nenhuma visita em {monthName(f.month)}.</Empty>
      )}
    </ChartCard>
  );
}

const REWARD = {
  unlocked: { label: tr('Liberadas', 'Desbloqueadas'), color: 'var(--color-chart-unlocked)', swatch: 'bg-chart-unlocked' },
  redeemed: { label: 'Resgatadas', color: 'var(--color-chart-redeemed)', swatch: 'bg-chart-redeemed' },
};

type RewardRow = Insights['rewards']['series'][number];

function RewardsCard({ data, animate }: { data: Insights; animate: boolean }) {
  const r = data.rewards;
  const hasData = r.series.some((m) => m.unlocked > 0 || m.redeemed > 0);
  const redeemedShare = sharePct(r.redeemedOfUnlocked, r.unlocked);
  const dias = (v: number | null) => (v === null ? '—' : v === 1 ? '1 dia' : `${n(v)} dias`);
  const stats = [
    { label: 'Para completar o cartão', value: dias(r.daysToComplete) },
    { label: tr('Entre liberar e resgatar', 'Entre desbloquear e resgatar'), value: dias(r.daysToRedeem) },
    { label: 'Já resgatadas', value: redeemedShare === null ? '—' : `${redeemedShare}%` },
  ];
  return (
    <ChartCard
      title="Recompensas"
      subtitle={`${tr('Liberadas', 'Desbloqueadas')} e resgatadas em cada mês. Os tempos são a mediana dos últimos ${data.months} meses.`}
      legend={<Legend items={[REWARD.unlocked, REWARD.redeemed]} />}
    >
      {hasData ? (
        <>
          <dl className="mt-4 grid grid-cols-3 gap-3">
            {stats.map((s) => (
              <div key={s.label}>
                <dt className="text-xs leading-snug text-stone-500">{s.label}</dt>
                <dd className="text-lg font-bold text-stone-900">{s.value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={r.series} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--color-stone-200)" />
                <XAxis dataKey="month" tickFormatter={monthTick} tickLine={false} axisLine={{ stroke: 'var(--color-stone-300)' }} tick={AXIS_TICK} minTickGap={4} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS_TICK} width={36} tickFormatter={n} />
                <Tooltip cursor={{ fill: 'var(--color-stone-100)' }} content={(p: TipProps<RewardRow>) => <RewardTip {...p} />} />
                <Bar dataKey="unlocked" name={REWARD.unlocked.label} fill={REWARD.unlocked.color} radius={[4, 4, 0, 0]} maxBarSize={16} isAnimationActive={animate} />
                <Bar dataKey="redeemed" name={REWARD.redeemed.label} fill={REWARD.redeemed.color} radius={[4, 4, 0, 0]} maxBarSize={16} isAnimationActive={animate} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <NumbersTable head={['Mês', REWARD.unlocked.label, REWARD.redeemed.label]} rows={r.series.map((m) => [monthLong(m.month), m.unlocked, m.redeemed])} />
        </>
      ) : (
        <Empty>Nenhuma recompensa no período. O gráfico aparece quando o primeiro cliente completar o cartão.</Empty>
      )}
    </ChartCard>
  );
}

function RewardTip({ active, payload }: TipProps<RewardRow>) {
  const m = payload?.[0]?.payload;
  if (!active || !m) return null;
  return (
    <TooltipBox title={monthLong(m.month)}>
      <TooltipRow swatch={REWARD.unlocked.swatch} label={REWARD.unlocked.label} value={n(m.unlocked)} />
      <TooltipRow swatch={REWARD.redeemed.swatch} label={REWARD.redeemed.label} value={n(m.redeemed)} />
    </TooltipBox>
  );
}

/** Visitas por dia da semana e hora: quanto mais escuro o quadrado, mais movimento. */
function HeatmapCard({ data }: { data: Insights }) {
  const cells = data.heatmap;
  const max = Math.max(0, ...cells.map((c) => c.visits));
  const hours = cells.map((c) => c.hour);
  const from = Math.min(...hours);
  const to = Math.max(...hours);
  const cols = cells.length ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [];
  const at = new Map(cells.map((c) => [`${c.weekday}-${c.hour}`, c.visits]));
  const peak = cells.reduce<(typeof cells)[number] | null>((best, c) => (!best || c.visits > best.visits ? c : best), null);
  const day = (w: number) => WEEKDAYS.find((d) => d.value === w)!;
  // Com muitas horas, mostra o rótulo de duas em duas para não encavalar.
  const step = cols.length > 12 ? 2 : 1;
  const shade = (v: number) => (v ? `color-mix(in oklab, var(--color-chart-returning) ${Math.round(15 + 85 * (v / max))}%, var(--color-stone-100))` : 'var(--color-stone-100)');

  return (
    <ChartCard title="Quando os clientes aparecem" subtitle={`Visitas por dia da semana e hora, nos últimos ${data.months} meses.`}>
      {peak ? (
        <>
          <p className="mt-4 text-sm text-stone-700">
            Maior movimento: <span className="font-semibold text-stone-900">{day(peak.weekday).label}, às {peak.hour}h</span> ({n(peak.visits)}{' '}
            {peak.visits === 1 ? 'visita' : 'visitas'}).
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-separate border-spacing-0.5 text-xs text-stone-500">
              <thead>
                <tr>
                  <th className="w-9" />
                  {cols.map((h, i) => (
                    <th key={h} scope="col" className="min-w-5 pb-0.5 text-center font-normal tabular-nums">
                      <span className={i % step ? 'sr-only' : ''}>{h}h</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {WEEKDAYS.map((d) => (
                  <tr key={d.value}>
                    <th scope="row" className="pr-1 text-left font-normal">
                      {d.short}
                    </th>
                    {cols.map((h) => {
                      const v = at.get(`${d.value}-${h}`) ?? 0;
                      return (
                        <td key={h} className="h-7 rounded" style={{ background: shade(v) }} title={`${d.label}, ${h}h: ${n(v)} ${v === 1 ? 'visita' : 'visitas'}`}>
                          <span className="sr-only">{n(v)}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex items-center justify-end gap-1.5 text-xs text-stone-500" aria-hidden>
            menos
            {[0, max * 0.25, max * 0.5, max * 0.75, max].map((v, i) => (
              <span key={i} className="h-3 w-3 rounded-sm" style={{ background: shade(v) }} />
            ))}
            mais
          </p>
        </>
      ) : (
        <Empty>Ainda não há visitas no período.</Empty>
      )}
    </ChartCard>
  );
}

function MonthTip({ active, payload }: TipProps<InsightsMonth>) {
  const m = payload?.[0]?.payload;
  if (!active || !m) return null;
  const share = sharePct(m.returningCustomers, m.customers);
  return (
    <TooltipBox title={monthLong(m.month)}>
      <TooltipRow swatch={SERIES.fresh.swatch} label={SERIES.fresh.label} value={n(m.newCustomers)} />
      <TooltipRow swatch={SERIES.returning.swatch} label={SERIES.returning.label} value={n(m.returningCustomers)} />
      <div className="mt-1 border-t border-stone-200 pt-1">
        <TooltipRow label="Clientes" value={n(m.customers)} />
        <TooltipRow label="Visitas" value={n(m.visits)} />
        {share !== null && <TooltipRow label="Já tinham vindo antes" value={`${share}%`} />}
      </div>
    </TooltipBox>
  );
}

function BucketTip({ active, payload }: TipProps<{ label: string; count: number; shareLabel: string }>) {
  const b = payload?.[0]?.payload;
  if (!active || !b) return null;
  return (
    <TooltipBox title={b.label}>
      <TooltipRow label="Retornos" value={n(b.count)} />
      <TooltipRow label="Parte do total" value={b.shareLabel} />
    </TooltipBox>
  );
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Quem passou do dobro do próprio intervalo habitual: os que sumiram há menos tempo primeiro, com atalho para o cadastro. */
function AtRiskCard({ data }: { data: Insights }) {
  const r = data.atRisk;
  return (
    <ChartCard
      title="Clientes em risco de não voltar"
      subtitle={`Já vieram 3 vezes ou mais e estão sem aparecer há mais que o dobro do intervalo habitual deles (até ${r.maxDays} dias).${data.storeId ? ' Conta só as visitas a esta unidade: o cliente pode estar indo a outra.' : ''}`}
    >
      {r.total > 0 ? (
        <>
          <p className="mt-4 text-3xl font-extrabold text-stone-900">{n(r.total)}</p>
          <p className="text-xs text-stone-500">
            {r.total === 1 ? 'cliente em risco agora' : 'clientes em risco agora'}
            {r.total > r.items.length && `. Abaixo, os ${r.items.length} que sumiram há menos tempo`}
          </p>
          <ul className="mt-3 divide-y divide-stone-100 text-sm">
            {r.items.map((c) => (
              <li key={c.membershipId} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0">
                  <Link href={`/painel/clientes/${c.membershipId}`} className="font-medium transition-colors hover:text-accent-600">
                    {c.name}
                  </Link>
                  <span className="block text-xs text-stone-500">
                    {plural(c.visits, 'visita', 'visitas')}, vinha a cada {plural(c.usualDays, 'dia', 'dias')}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-stone-600">
                  <span className="font-semibold tabular-nums text-stone-900">{plural(c.daysSince, 'dia', 'dias')}</span> sem vir
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-stone-500">
            Para chamar de volta, envie uma{' '}
            <Link href="/painel/notificacoes" className="font-medium text-accent-600 underline">
              notificação
            </Link>
            . O público mais próximo lá é o de clientes sem visita há 30 dias.
          </p>
        </>
      ) : (
        <Empty>Nenhum cliente em risco agora: quem costuma vir está vindo no ritmo de sempre.</Empty>
      )}
    </ChartCard>
  );
}

/** Dos clientes que receberam cada notificação, quantos vieram nos dias seguintes. */
function AnnouncementsCard({ data }: { data: Insights }) {
  const a = data.announcements;
  return (
    <ChartCard
      title="Depois das notificações"
      subtitle={`${data.storeId ? 'Dos clientes desta unidade que receberam cada notificação, quantos vieram a ela' : 'Dos clientes que receberam cada notificação, quantos vieram'} nos ${a.windowDays} dias seguintes. Vir depois não prova que foi por causa dela.`}
    >
      {a.items.length ? (
        <ul className="mt-4 space-y-4">
          {a.items.map((x) => {
            const share = sharePct(x.came, x.recipients) ?? 0;
            return (
              <li key={x.id}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-stone-800">{x.title}</span>
                    <span className="block text-xs text-stone-500">
                      {formatShortDate(x.sentAt)} · {n(x.recipients)} {x.recipients === 1 ? 'recebeu' : 'receberam'}
                      {!x.closed && ' · ainda em andamento'}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-stone-600">
                    <span className="font-semibold text-stone-900">{share}%</span> · {n(x.came)} {x.came === 1 ? 'veio' : 'vieram'}
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-stone-100" aria-hidden>
                  {x.came > 0 && <div className="h-2 rounded-full bg-chart-returning" style={{ width: `${Math.max(share, 1)}%` }} />}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>Nenhuma notificação enviada nos últimos {data.months} meses.</Empty>
      )}
    </ChartCard>
  );
}

interface SpendRow {
  month: string;
  amountCents: number;
  purchases: number;
  /** Valor médio por compra, em centavos; null no mês sem compra. */
  ticket: number | null;
}

/** Sem os centavos quando são zero, para o eixo: "R$ 85". */
const moneyTick = (cents: number) => formatMoney(cents).replace(/[.,]00(?=\D*$)/, '');

/** Programa por valor: ticket médio por mês, com o valor lançado e o número de compras. */
function SpendCard({ data, spend, animate }: { data: Insights; spend: NonNullable<Insights['spend']>; animate: boolean }) {
  const rows: SpendRow[] = spend.map((m) => ({ ...m, ticket: m.purchases ? Math.round(m.amountCents / m.purchases) : null }));
  const amount = rows.reduce((s, m) => s + m.amountCents, 0);
  const purchases = rows.reduce((s, m) => s + m.purchases, 0);
  const stats = [
    { label: 'Ticket médio no período', value: purchases ? formatMoney(Math.round(amount / purchases)) : '—' },
    { label: tr('Valor lançado', 'Valor registado'), value: formatMoney(amount) },
    { label: 'Compras', value: n(purchases) },
  ];
  return (
    <ChartCard
      wide
      title="Ticket médio"
      subtitle={tr(
        `Programas por valor e por pontos: valor médio de cada compra lançada no cartão, nos últimos ${data.months} meses. Só as compras dos clientes do programa.`,
        `Programas por valor e por pontos: valor médio de cada compra registada no cartão, nos últimos ${data.months} meses. Só as compras dos clientes do programa.`,
      )}
    >
      {purchases > 0 ? (
        <>
          <dl className="mt-4 grid grid-cols-3 gap-3 sm:max-w-xl">
            {stats.map((s) => (
              <div key={s.label}>
                <dt className="text-xs leading-snug text-stone-500">{s.label}</dt>
                <dd className="text-lg font-bold text-stone-900">{s.value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-stone-200)" />
                <XAxis dataKey="month" tickFormatter={monthTick} tickLine={false} axisLine={{ stroke: 'var(--color-stone-300)' }} tick={AXIS_TICK} minTickGap={4} />
                <YAxis domain={[0, 'auto']} tickLine={false} axisLine={false} tick={AXIS_TICK} width={64} tickFormatter={moneyTick} />
                <Tooltip cursor={{ stroke: 'var(--color-stone-300)' }} content={(p: TipProps<SpendRow>) => <SpendTip {...p} />} />
                <Line
                  dataKey="ticket"
                  name="Ticket médio"
                  stroke="var(--color-chart-spend)"
                  strokeWidth={2}
                  dot={{ r: 4, fill: 'var(--color-chart-spend)', stroke: 'var(--color-surface)', strokeWidth: 2 }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={animate}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <NumbersTable
            head={['Mês', 'Ticket médio', tr('Valor lançado', 'Valor registado'), 'Compras']}
            rows={rows.map((m) => [monthLong(m.month), m.ticket === null ? '—' : formatMoney(m.ticket), formatMoney(m.amountCents), m.purchases])}
          />
        </>
      ) : (
        <Empty>{tr('Nenhuma compra lançada por valor no período.', 'Nenhuma compra registada por valor no período.')}</Empty>
      )}
    </ChartCard>
  );
}

function SpendTip({ active, payload }: TipProps<SpendRow>) {
  const m = payload?.[0]?.payload;
  if (!active || !m) return null;
  return (
    <TooltipBox title={monthLong(m.month)}>
      <TooltipRow swatch="bg-chart-spend" label="Ticket médio" value={m.ticket === null ? '—' : formatMoney(m.ticket)} />
      <div className="mt-1 border-t border-stone-200 pt-1">
        <TooltipRow label={tr('Valor lançado', 'Valor registado')} value={formatMoney(m.amountCents)} />
        <TooltipRow label="Compras" value={n(m.purchases)} />
      </div>
    </TooltipBox>
  );
}
