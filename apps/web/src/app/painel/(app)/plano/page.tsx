'use client';

import { Check, Lock } from 'lucide-react';
import { LOCALE, tr } from '@/lib/region';
import { useEffect } from 'react';
import { usePanel } from '@/components/panel-context';
import { PlanCompare } from '@/components/plan-compare';
import { ProgressBar } from '@/components/stamps';
import { Alert, Badge, Card, FullPageSpinner, cx } from '@/components/ui';
import { BASE_CARD_STYLES, CARD_STYLES } from '@/lib/card-theme';
import { CONTACT_EMAIL, mailtoContact } from '@/lib/contact';
import { PlanInfo, SUPPORT_LABELS, Usage, brl, daysLeft, planNotice, recommendationText } from '@/lib/plan';

export default function PlanPage() {
  const { plan, reload } = usePanel();
  // O uso muda com o que é feito nas outras abas: atualiza ao abrir.
  useEffect(() => {
    reload();
  }, [reload]);
  if (!plan) return <FullPageSpinner />;
  const notice = planNotice(plan);
  const left = daysLeft(plan.expiresAt);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{tr('Meu plano', 'O meu plano')}</h1>
      {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}
      {plan.recommendation && (
        <Alert kind="info">
          {recommendationText(plan.recommendation)}{' '}
          {tr('Para mudar, fale com o suporte do Acumulaê pelo e-mail', 'Para mudar, contacte o suporte do Acumulaê pelo e-mail')}{' '}
          <a href={mailtoContact(`Mudar para o plano ${plan.recommendation.name}`)} className="font-semibold underline">
            {CONTACT_EMAIL}
          </a>
          .
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 to-brand-deep p-5 text-white shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm text-white/80">Plano contratado</p>
                <p className="text-3xl font-extrabold">{plan.contracted.name}</p>
                {plan.expired && (
                  <p className="mt-1 theme-light inline-block rounded-lg bg-white px-2 py-0.5 text-sm font-medium text-red-700">
                    {tr(`Vencido: valendo os recursos do plano ${plan.plan.name}`, `Expirado: estão em vigor os recursos do plano ${plan.plan.name}`)}
                  </p>
                )}
              </div>
              {!plan.expired &&
                (plan.plan.priceCents > 0 ? (
                  <p className="text-right">
                    <span className="text-2xl font-bold">{brl(plan.plan.priceCents)}</span>
                    <span className="block text-xs text-white/80">por mês</span>
                  </p>
                ) : (
                  // Preço 0 = valor personalizado, combinado com o Acumulaê (ex.: Piloto).
                  <p className="text-right text-sm font-semibold text-white/90">Valor personalizado</p>
                ))}
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl bg-white/15 px-3 py-2">
                <dt className="text-white/80">Validade</dt>
                <dd className="font-semibold">
                  {plan.expiresAt ? new Date(plan.expiresAt).toLocaleDateString(LOCALE) : tr('Sem data de vencimento', 'Sem data de expiração')}
                  {left !== null && left > 0 && <span className="font-normal text-white/80"> · {left === 1 ? 'falta 1 dia' : `faltam ${left} dias`}</span>}
                </dd>
              </div>
              <div className="rounded-xl bg-white/15 px-3 py-2">
                <dt className="text-white/80">Suporte</dt>
                <dd className="font-semibold">{SUPPORT_LABELS[plan.plan.supportChannel]}</dd>
              </div>
            </dl>
          </section>

          <Card>
            <h2 className="mb-4 font-semibold">Uso do plano</h2>
            <div className="space-y-4">
              <UsageRow label="Programas ativos" usage={plan.limits.activePrograms} />
              <UsageRow
                label="Unidades ativas"
                usage={plan.limits.stores}
                hint={
                  plan.limits.stores.extraPriceCents !== null
                    ? tr(
                        `Inclusas no plano: ${plan.limits.stores.included}. Unidade extra: ${brl(plan.limits.stores.extraPriceCents)} por mês.`,
                        `Incluídas no plano: ${plan.limits.stores.included}. Unidade adicional: ${brl(plan.limits.stores.extraPriceCents)} por mês.`,
                      )
                    : undefined
                }
              />
              <UsageRow label="Funcionários (com convites pendentes)" usage={plan.limits.staff} />
              {plan.limits.announcementsPerMonth.max === 0 ? (
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">Notificações aos clientes</span>
                  <span className="text-stone-500">{tr('Não incluídas no seu plano', 'Não incluídas no seu plano')}</span>
                </div>
              ) : (
                <UsageRow
                  label="Notificações aos clientes neste mês"
                  usage={plan.limits.announcementsPerMonth}
                  hint={`${
                    plan.limits.announcementsPerMonth.perStore !== null && plan.limits.stores.max !== null && plan.limits.stores.max > 1
                      ? `${plan.limits.announcementsPerMonth.perStore} por unidade contratada (${plan.limits.stores.max} unidades), para usar em qualquer uma. `
                      : ''
                  }${tr('O limite renova no dia 1º de cada mês.', 'O limite é renovado no dia 1 de cada mês.')}`}
                />
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-4 font-semibold">Recursos</h2>
            <ul className="space-y-2.5 text-sm">
              <Feature on>{tr('Caixa com QR pessoal, QR temporário e telefone', 'Caixa com QR pessoal, QR temporário e telemóvel')}</Feature>
              <Feature on>Painel com clientes e histórico</Feature>
              <Feature on>{tr('Logo e cores do cartão', 'Logótipo e cores do cartão')}</Feature>
              <Feature on={plan.features.maxStampIcons > 5}>
                {plan.features.maxStampIcons > 5
                  ? tr(`${plan.features.maxStampIcons} ícones de selo`, `${plan.features.maxStampIcons} ícones de carimbo`)
                  : tr(
                      `${plan.features.maxStampIcons} ícones de selo (15 nos planos acima)`,
                      `${plan.features.maxStampIcons} ícones de carimbo (15 nos planos superiores)`,
                    )}
              </Feature>
              <Feature on={plan.features.cardCustomization}>
                {plan.features.cardCustomization
                  ? `${CARD_STYLES.length} modelos de cartão`
                  : tr(
                      `${BASE_CARD_STYLES} modelos de cartão (${CARD_STYLES.length} nos planos acima)`,
                      `${BASE_CARD_STYLES} modelos de cartão (${CARD_STYLES.length} nos planos superiores)`,
                    )}
              </Feature>
              <Feature on={plan.features.customStampImage}>{tr('Imagem própria no selo', 'Imagem própria no carimbo')}</Feature>
              <Feature on={plan.features.reports}>Notificação só para aniversariantes ou inativos e relatório por funcionário</Feature>
              <Feature on={plan.features.customerExport}>Exportar clientes (CSV)</Feature>
              <Feature on={plan.features.networkDashboard}>Painel consolidado da rede</Feature>
            </ul>
          </Card>

          <Card className="border-secondary-300 bg-secondary-100">
            <h2 className="font-semibold">{tr('Quer mudar de plano ou contratar unidades extras?', 'Quer mudar de plano ou contratar unidades adicionais?')}</h2>
            <p className="mt-1 text-sm text-stone-700">
              {tr('Fale com o suporte do Acumulaê pelo e-mail', 'Contacte o suporte do Acumulaê pelo e-mail')}{' '}
              <a href={mailtoContact('Mudar de plano')} className="font-semibold underline">
                {CONTACT_EMAIL}
              </a>
              {tr(
                '. A troca vale na hora, e nada do que você já configurou é apagado: recursos que voltarem a ser liberados reaparecem como estavam.',
                '. A mudança tem efeito imediato, e nada do que já configurou é apagado: os recursos que voltarem a ficar disponíveis reaparecem como estavam.',
              )}
            </p>
            <UpgradeHint plan={plan} />
          </Card>
        </div>
      </div>

      <PlanCompare />
    </div>
  );
}

function UsageRow({ label, usage, hint, warnRatio = 1 }: { label: string; usage: Usage; hint?: string; warnRatio?: number }) {
  // Vermelho só quando passa do limite; no limite (ex.: 1 de 1 programa) é só um aviso.
  const over = usage.max !== null && usage.used > usage.max;
  const warn = usage.max !== null && usage.used >= usage.max * warnRatio;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className={cx('tabular-nums', over ? 'font-semibold text-red-700' : warn ? 'font-semibold text-amber-700' : 'text-stone-600')}>
          {usage.max === null ? `${usage.used} · ilimitado` : `${usage.used} de ${usage.max}`}
        </span>
      </div>
      {usage.max !== null && <ProgressBar value={usage.used} max={usage.max} color={over ? '#b91c1c' : warn ? '#d97706' : '#16a34a'} />}
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

function Feature({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <li className={cx('flex items-start gap-2', !on && 'text-stone-400')}>
      {on ? (
        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={3} aria-hidden />
      ) : (
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      )}
      <span>{children}</span>
    </li>
  );
}

/** Sugere o plano seguinte com base no que está no limite. */
function UpgradeHint({ plan }: { plan: PlanInfo }) {
  // max 0 = recurso fora do plano (notificações), não "no limite".
  const full = Object.entries(plan.limits).filter(([, u]) => u.max !== null && u.max > 0 && u.used >= u.max).map(([k]) => k);
  if (!full.length || plan.plan.code === 'REDE') return null;
  const labels: Record<string, string> = {
    activePrograms: 'programas',
    stores: 'unidades',
    staff: 'funcionários',
    announcementsPerMonth: 'notificações do mês',
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span>No limite:</span>
      {full.map((k) => (
        <Badge key={k} color="amber">
          {labels[k]}
        </Badge>
      ))}
    </div>
  );
}
