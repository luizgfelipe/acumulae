'use client';

import { ComponentProps, ReactNode, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card } from '@/components/ui';
import { Insights, InsightsMonth, bucketLabel, bucketShort, monthLong, monthName, monthTick, sharePct } from '@/lib/insights';
import { LOCALE } from '@/lib/region';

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

function ChartCard({ title, subtitle, legend, children }: { title: string; subtitle: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-4 sm:p-5">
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
    </div>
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
