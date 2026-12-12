'use client';

import { Check, Star } from 'lucide-react';
import { LOCALE, tr } from '@/lib/region';
import { staffApi } from '@/lib/api';
import { BASE_CARD_STYLES, CARD_STYLES } from '@/lib/card-theme';
import { CONTACT_EMAIL, mailtoContact } from '@/lib/contact';
import { ComparePlan, ComparePlans, SUPPORT_LABELS, brl } from '@/lib/plan';
import { useLoad } from '@/lib/use-load';
import { Alert, Badge, cx } from './ui';

/** Plano em destaque na comparação, com o selo "Mais escolhido". */
const FEATURED_PLAN = 'PROFISSIONAL';

const SUPPORT_RANK: Record<ComparePlan['supportChannel'], number> = { EMAIL: 0, WHATSAPP: 1, WHATSAPP_PRIORITARIO: 2 };

/** Limite numérico: null = ilimitado (vale mais que qualquer número). */
const rankLimit = (n: number | null) => (n === null ? Number.POSITIVE_INFINITY : n);
const limit = (n: number | null, unit: string) => (n === null ? 'Ilimitados' : `Até ${n.toLocaleString(LOCALE)} ${unit}`);

/** Plano que pode ter mais de uma unidade (inclusas ou extras). */
const multiStore = (p: ComparePlan) => p.limits.includedStores > 1 || p.limits.extraStorePriceCents !== null;

interface Row {
  label: string;
  /** Texto da célula; boolean vira ✓ ou "—". */
  value: (p: ComparePlan) => string | boolean;
  /** Para destacar o que é melhor que o plano atual (maior = melhor). */
  rank: (p: ComparePlan) => number;
  hint?: (p: ComparePlan) => string | null;
}

const ROWS: Row[] = [
  {
    label: 'Programas ativos',
    value: (p) => (p.limits.activePrograms === null ? 'Ilimitados' : p.limits.activePrograms === 1 ? '1 programa' : `${p.limits.activePrograms} programas`),
    rank: (p) => rankLimit(p.limits.activePrograms),
  },
  {
    label: 'Unidades',
    value: (p) => (p.limits.includedStores === 1 ? '1 unidade' : `${p.limits.includedStores} unidades`),
    rank: (p) => p.limits.includedStores + (p.limits.extraStorePriceCents !== null ? 0.5 : 0),
    hint: (p) => (p.limits.extraStorePriceCents !== null ? `Extra: ${brl(p.limits.extraStorePriceCents)}/mês cada` : 'Sem unidade extra'),
  },
  { label: 'Funcionários', value: (p) => limit(p.limits.staff, 'pessoas'), rank: (p) => rankLimit(p.limits.staff) },
  {
    label: 'Notificações aos clientes',
    // Sem unidade extra à venda e com 1 inclusa (Essencial), "por unidade" não diz nada: mostra só o total.
    // 0 = o plano não inclui notificações: vira "—".
    value: (p) =>
      p.limits.announcementsPerStore === null
        ? 'Ilimitadas'
        : p.limits.announcementsPerStore === 0
          ? false
          : multiStore(p)
          ? `${p.limits.announcementsPerStore} por unidade/mês`
          : `${p.limits.announcementsPerStore} por mês`,
    rank: (p) => rankLimit(p.limits.announcementsPerStore),
    hint: (p) => {
      const n = p.limits.announcementsPerStore;
      if (n === null || n === 0 || !multiStore(p)) return null;
      return p.limits.includedStores > 1
        ? `${n * p.limits.includedStores} por mês com as ${p.limits.includedStores} unidades, para usar em qualquer uma`
        : 'Cada unidade extra soma ao total';
    },
  },
  { label: tr('Ícones de selo', 'Ícones de carimbo'), value: (p) => `${p.features.maxStampIcons} ícones`, rank: (p) => p.features.maxStampIcons },
  { label: tr('Imagem própria no selo', 'Imagem própria no carimbo'), value: (p) => p.features.customStampImage, rank: (p) => +p.features.customStampImage },
  {
    label: 'Modelos de cartão',
    value: (p) => `${p.features.cardCustomization ? CARD_STYLES.length : BASE_CARD_STYLES} modelos`,
    rank: (p) => +p.features.cardCustomization,
  },
  {
    label: 'Notificação por filtro e relatório por funcionário',
    value: (p) => p.features.reports,
    rank: (p) => +p.features.reports,
    hint: (p) => (p.features.reports ? 'Aniversariantes do mês e inativos' : null),
  },
  { label: 'Exportar clientes (CSV)', value: (p) => p.features.customerExport, rank: (p) => +p.features.customerExport },
  { label: 'Painel consolidado da rede', value: (p) => p.features.networkDashboard, rank: (p) => +p.features.networkDashboard },
  { label: 'Suporte', value: (p) => SUPPORT_LABELS[p.supportChannel], rank: (p) => SUPPORT_RANK[p.supportChannel] },
];

/** Comparação dos planos: o atual em destaque e, nos outros, o que muda em relação a ele. */
export function PlanCompare() {
  const { data, error } = useLoad(() => staffApi<ComparePlans>('/api/admin/plans'), []);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;
  const current = data.items.find((p) => p.code === data.current);

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Compare os planos</h2>
        <p className="text-sm text-stone-600">
          {tr(
            'Em verde, o que cada plano tem a mais que o seu. Para mudar, toque no plano e fale com o suporte por e-mail.',
            'A verde, o que cada plano tem a mais do que o seu. Para mudar, toque no plano e contacte o suporte por e-mail.',
          )}
        </p>
      </div>
      {/* pt-3: espaço para o selo "Mais escolhido", que fica metade para fora do card. */}
      <div className={cx('grid gap-4 pt-3 sm:grid-cols-2', data.items.length >= 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3')}>
        {data.items.map((p) => {
          const mine = p.code === data.current;
          const featured = p.code === FEATURED_PLAN;
          return (
            <div
              key={p.code}
              className={cx(
                'relative flex flex-col rounded-2xl border p-5 transition duration-200 ease-out hover:-translate-y-1 hover:shadow-lg hover:shadow-black/10',
                featured
                  ? 'border-brand-400 bg-gradient-to-b from-brand-50 to-surface shadow-md shadow-brand-600/15'
                  : 'border-stone-200 bg-surface shadow-sm',
                mine && 'ring-2 ring-brand-500',
              )}
            >
              {featured && (
                <span className="absolute -top-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-brand-600 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white shadow-sm">
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
                  Mais escolhido
                </span>
              )}
              <div className={cx('flex items-start justify-between gap-2', featured && 'mt-1')}>
                <h3 className={cx('text-xl font-extrabold', featured && 'text-brand-900')}>{p.name}</h3>
                {mine && <Badge color="brand">{tr('Seu plano', 'O seu plano')}</Badge>}
              </div>
              {/* Preço 0 = valor personalizado, combinado com o Acumulaê (ex.: Piloto). */}
              {p.priceCents > 0 ? (
                <p className="mt-1">
                  <span className={cx('font-bold', featured ? 'text-3xl' : 'text-2xl')}>{brl(p.priceCents)}</span>
                  <span className="text-sm text-stone-500"> /mês</span>
                </p>
              ) : (
                <p className="mt-1 font-semibold text-stone-600">Valor personalizado</p>
              )}
              <dl className={cx('mt-4 flex-1 divide-y text-sm', featured ? 'divide-brand-100' : 'divide-stone-100')}>
                {ROWS.map((r) => {
                  const v = r.value(p);
                  const better = !mine && current && r.rank(p) > r.rank(current);
                  const worse = !mine && current && r.rank(p) < r.rank(current);
                  const hint = r.hint?.(p);
                  return (
                    <div key={r.label} className="flex items-start justify-between gap-3 py-2">
                      <dt className="text-stone-600">{r.label}</dt>
                      <dd className={cx('text-right font-medium', better && 'text-emerald-700', worse && 'text-stone-400')}>
                        {typeof v === 'boolean' ? (
                          v ? (
                            <Check className="inline h-4.5 w-4.5 text-emerald-600" strokeWidth={3} aria-label="Incluído" />
                          ) : (
                            <span aria-label="Não incluído">—</span>
                          )
                        ) : (
                          v
                        )}
                        {hint && <span className="block text-xs font-normal text-stone-500">{hint}</span>}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {!mine && (
                <a
                  href={mailtoContact(`Mudar para o plano ${p.name}`)}
                  title={tr(`Fale com o suporte pelo e-mail ${CONTACT_EMAIL}`, `Contacte o suporte pelo e-mail ${CONTACT_EMAIL}`)}
                  className={cx(
                    'mt-4 inline-flex h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold transition-colors',
                    featured
                      ? 'bg-brand-600 text-white shadow-sm hover:bg-brand-strong'
                      : 'border border-stone-300 bg-surface text-stone-800 hover:border-stone-400 hover:bg-stone-50',
                  )}
                >
                  Quero o {p.name}
                </a>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
