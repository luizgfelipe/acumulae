'use client';

import { LOCALE, tr } from '@/lib/region';
import Link from 'next/link';
import { useState } from 'react';
import { Delta, InsightsSection } from '@/components/insights';
import { usePanel } from '@/components/panel-context';
import { Card, FullPageSpinner, LoadError, LoadingOverlay, Select } from '@/components/ui';
import { staffApi } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { Insights, monthLong, monthName, monthsBetween } from '@/lib/insights';
import { useLoad } from '@/lib/use-load';

interface Dashboard {
  since: string;
  /** Mês dos números ("AAAA-MM"), o corrente e o primeiro que dá para escolher. */
  month: string;
  /** Unidade do filtro; null = o estabelecimento inteiro. */
  storeId: string | null;
  currentMonth: string;
  firstMonth: string;
  members: number;
  newMembersThisMonth: number;
  stampsThisMonth: number;
  visitsThisMonth: number;
  rewardsUnlockedThisMonth: number;
  rewardsRedeemedThisMonth: number;
  rewardsAvailableNow: number;
  unitLabelPlural: string;
  activePrograms: number;
}

export default function DashboardPage() {
  const { me, plan } = usePanel();
  // Mês anterior, variação e indicadores de retorno: só nos planos com relatórios. Sem eles, o painel mostra o mês corrente.
  const reports = !!plan?.features.reports;
  // null = mês corrente.
  const [month, setMonth] = useState<string | null>(null);
  const [months, setMonths] = useState<6 | 12>(6);
  // null = o estabelecimento inteiro. O filtro só aparece com mais de uma unidade.
  const [storeId, setStoreId] = useState<string | null>(null);
  const stores = useLoad(() => (reports ? staffApi<Array<{ id: string; name: string }>>('/api/admin/stores') : Promise.resolve([])), [reports]);
  const query = [month && `month=${month}`, storeId && `storeId=${storeId}`].filter(Boolean).join('&');
  const { data, error, loading, reload } = useLoad(() => staffApi<Dashboard>(`/api/admin/dashboard?${query}`), [query]);
  const insights = useLoad(
    () => (reports ? staffApi<Insights>(`/api/admin/insights?months=${months}&${query}`) : Promise.resolve(null)),
    [reports, months, query],
  );

  if (!data) return error ? <LoadError message={error} onRetry={reload} retrying={loading} /> : <FullPageSpinner />;

  const past = data.month !== data.currentMonth;
  // Os dois carregam separados: a variação só aparece quando é do mesmo mês dos números.
  const cmp = reports && insights.data?.comparison.month === data.month && insights.data.storeId === data.storeId ? insights.data.comparison : undefined;
  const storeName = stores.data?.find((s) => s.id === data.storeId)?.name;
  const vs = cmp ? monthName(cmp.previousMonth) : '';
  // `delta`: número do mês e o do período de comparação.
  const tiles: Array<{ label: string; value: number; hint?: string; delta?: [number, number] }> = [
    {
      label: `${storeName ? 'Clientes da unidade' : 'Clientes vinculados'}${past ? ' até o fim do mês' : ''}`,
      value: data.members,
      hint: `+${data.newMembersThisMonth} ${past ? 'no mês' : 'este mês'}`,
      delta: cmp && [cmp.current.newMembers, cmp.previous.newMembers],
    },
    {
      label: `${cap(data.unitLabelPlural)} no mês`,
      value: data.stampsThisMonth,
      hint: tr(`${data.visitsThisMonth} lançamentos`, `${data.visitsThisMonth} registos`),
      delta: cmp && [cmp.current.stamps, cmp.previous.stamps],
    },
    {
      label: tr('Recompensas liberadas no mês', 'Recompensas desbloqueadas no mês'),
      value: data.rewardsUnlockedThisMonth,
      delta: cmp && [cmp.current.rewardsUnlocked, cmp.previous.rewardsUnlocked],
    },
    { label: 'Recompensas resgatadas no mês', value: data.rewardsRedeemedThisMonth, delta: cmp && [cmp.current.rewardsRedeemed, cmp.previous.rewardsRedeemed] },
    { label: 'Recompensas a resgatar', value: data.rewardsAvailableNow, hint: storeName ? tr('liberadas nesta unidade', 'desbloqueadas nesta unidade') : 'disponíveis agora' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Olá, {me.user.name.split(' ')[0]}!</h1>
          <p className="text-stone-600">
            {past ? `Resumo de ${monthLong(data.month)}` : `Resumo desde ${formatDate(data.since)}`}
            {storeName ? `, unidade ${storeName}.` : '.'}
            {cmp && (cmp.partial ? ` As variações comparam com o mesmo período de ${vs}.` : ` As variações comparam com ${vs}.`)}
          </p>
        </div>
        {reports && (
          <div className="flex flex-wrap items-center gap-2">
            {(stores.data?.length ?? 0) > 1 && (
              <Select aria-label="Unidade" value={storeId ?? ''} onChange={(e) => setStoreId(e.target.value || null)} className="h-10 w-auto! text-sm">
                <option value="">Todas as unidades</option>
                {stores.data!.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
            <Select
              aria-label="Mês dos números"
              value={data.month}
              onChange={(e) => setMonth(e.target.value === data.currentMonth ? null : e.target.value)}
              className="h-10 w-auto! text-sm"
            >
              {monthsBetween(data.firstMonth, data.currentMonth).map((m) => (
                <option key={m} value={m}>
                  {cap(monthLong(m))}
                  {m === data.currentMonth ? ' (em andamento)' : ''}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
      {error && <LoadError message={error} onRetry={reload} retrying={loading} />}
      {data.activePrograms === 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border-2 border-brand-200 bg-brand-50 p-5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-brand-900">Falta o programa de fidelidade</p>
            <p className="text-sm text-brand-900/80">
              {tr(
                'Crie (ou ative) um programa para começar: por selo, por valor gasto ou por pontos. Sem ele, o caixa não lança e os clientes não conseguem participar.',
                'Crie (ou ative) um programa para começar: por carimbo, por valor gasto ou por pontos. Sem ele, o caixa não regista e os clientes não conseguem participar.',
              )}
            </p>
          </div>
          <Link
            href="/painel/programas"
            className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 px-4 font-semibold text-white transition hover:bg-brand-strong"
          >
            Ir para Programas
          </Link>
        </div>
      )}
      <LoadingOverlay loading={loading || (reports && insights.loading)}>
        <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        {tiles.map((t) => (
          <Card key={t.label} className="p-4 sm:p-5">
            <p className="text-xs leading-snug text-stone-500 sm:text-sm">{t.label}</p>
            <p className="mt-1 text-3xl font-extrabold tabular-nums sm:text-4xl">{t.value.toLocaleString(LOCALE)}</p>
            {t.hint && <p className="mt-1 text-xs text-stone-500">{t.hint}</p>}
            {t.delta && cmp && <Delta current={t.delta[0]} previous={t.delta[1]} vs={vs} partial={cmp.partial} />}
          </Card>
        ))}
      </div>
      {reports && insights.error && <LoadError message={insights.error} onRetry={insights.reload} retrying={insights.loading} />}
      {reports && insights.data && <InsightsSection data={insights.data} storeName={insights.data.storeId ? stores.data?.find((s) => s.id === insights.data!.storeId)?.name : undefined} months={months} onMonths={setMonths} />}
        </div>
      </LoadingOverlay>
    </div>
  );
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
