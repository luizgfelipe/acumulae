'use client';

import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import dynamic from 'next/dynamic';
import { Card, Spinner, cx } from '@/components/ui';
import { Insights, changePct, monthName, sharePct } from '@/lib/insights';
import { LOCALE, tr } from '@/lib/region';
import { plural } from '@/lib/format';

const InsightsCharts = dynamic(() => import('@/components/insights-charts'), {
  ssr: false,
  loading: () => (
    <div className="grid h-72 place-items-center text-brand-600">
      <Spinner />
    </div>
  ),
});

/**
 * Variação contra o mês anterior (`partial`: mês em andamento, contra o mesmo trecho do anterior). Sem base de comparação (anterior zerado) não mostra nada.
 * `points`: a variação já vem pronta, em pontos percentuais (para taxas).
 */
export function Delta({ current, previous, points, vs, partial }: { current: number; previous: number; points?: boolean; vs: string; partial: boolean }) {
  const change = points ? current - previous : changePct(current, previous);
  if (change === null) return null;
  const Icon = change > 0 ? TrendingUp : change < 0 ? TrendingDown : Minus;
  const text = `${change > 0 ? '+' : ''}${change.toLocaleString(LOCALE)}${points ? ' p.p.' : '%'}`;
  return (
    <p
      className={cx(
        'mt-1 flex items-center gap-1 text-xs font-semibold',
        change > 0 ? 'text-emerald-700' : change < 0 ? 'text-red-700' : 'text-stone-500',
      )}
      title={partial ? `Comparado com o mesmo período de ${vs}` : `Comparado com ${vs}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {text}
      <span className="font-normal text-stone-500">vs. {vs}</span>
    </p>
  );
}

/** Indicadores de retorno (Profissional e Rede): números do mês, novos x recorrentes e intervalo entre visitas. */
export function InsightsSection({
  data,
  storeName,
  months,
  onMonths,
  loading,
}: {
  data: Insights;
  /** Nome da unidade do filtro; sem ele, o estabelecimento inteiro. */
  storeName?: string;
  months: 6 | 12;
  onMonths: (m: 6 | 12) => void;
  loading: boolean;
}) {
  const { current, previous, previousMonth, partial, month } = data.comparison;
  const vs = monthName(previousMonth);
  const share = sharePct(current.returningCustomers, current.customers);
  const prevShare = sharePct(previous.returningCustomers, previous.customers);
  const median = data.interval.medianDays;

  return (
    <section className="space-y-3 sm:space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Retorno dos clientes{storeName ? `: ${storeName}` : ''}</h2>
          <p className="text-sm text-stone-600">
            {tr(
              'Só os clientes que usam o cartão. Visita é um dia com lançamento: dois lançamentos no mesmo dia contam uma vez.',
              'Só os clientes que usam o cartão. Visita é um dia com registo: dois registos no mesmo dia contam uma vez.',
            )}
            {data.storeId &&
              tr(
                ' Só os lançamentos desta unidade: cliente novo é quem veio nela pela primeira vez, mesmo já sendo cliente de outra.',
                ' Só os registos desta unidade: cliente novo é quem veio nela pela primeira vez, mesmo já sendo cliente de outra.',
              )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {loading && <Spinner className="h-4 w-4 text-brand-600" />}
          <div role="group" aria-label="Período dos gráficos" className="inline-flex rounded-xl border border-stone-300 bg-surface p-0.5 text-sm">
            {([6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={months === m}
                onClick={() => onMonths(m)}
                className={cx(
                  'h-8 rounded-[10px] px-3 font-medium transition-colors',
                  months === m ? 'bg-stone-900 text-surface' : 'text-stone-600 hover:bg-stone-100',
                )}
              >
                {m} meses
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        <Card className="p-4 sm:p-5">
          <p className="text-xs leading-snug text-stone-500 sm:text-sm">Clientes que vieram em {monthName(month)}</p>
          <p className="mt-1 text-3xl font-extrabold sm:text-4xl">{current.customers.toLocaleString(LOCALE)}</p>
          <p className="mt-1 text-xs text-stone-500">em {plural(current.visits, 'visita', 'visitas')}</p>
          <Delta current={current.customers} previous={previous.customers} vs={vs} partial={partial} />
        </Card>
        <Card className="p-4 sm:p-5">
          <p className="text-xs leading-snug text-stone-500 sm:text-sm">Já tinham vindo antes</p>
          <p className="mt-1 text-3xl font-extrabold sm:text-4xl">{share === null ? '—' : `${share}%`}</p>
          <p className="mt-1 text-xs text-stone-500">
            {current.returningCustomers.toLocaleString(LOCALE)} de {plural(current.customers, 'cliente', 'clientes')} do mês
          </p>
          {share !== null && prevShare !== null && <Delta current={share} previous={prevShare} points vs={vs} partial={partial} />}
        </Card>
        <Card className="col-span-2 p-4 sm:p-5 xl:col-span-1">
          <p className="text-xs leading-snug text-stone-500 sm:text-sm">Intervalo entre visitas</p>
          <p className="mt-1 text-3xl font-extrabold sm:text-4xl">{median === null ? '—' : plural(median, 'dia', 'dias')}</p>
          <p className="mt-1 text-xs text-stone-500">
            {median === null
              ? `Ninguém voltou nos últimos ${data.months} meses.`
              : `Metade dos retornos acontece em até ${plural(median, 'dia', 'dias')} (${plural(data.interval.returns, 'retorno', 'retornos')} em ${data.months} meses).`}
          </p>
        </Card>
      </div>

      <InsightsCharts data={data} />
    </section>
  );
}
