'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { StampGrid } from '@/components/stamps';
import { Alert, Badge, Button, Card, FullPageSpinner, LinkButton, TenantAvatar, cx } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { cardDisplay, leftoverLabel, rewardsLabel } from '@/lib/card-display';
import { WhatsAppIcon } from '@/components/whatsapp-icon';
import { BrandColors, cardTheme } from '@/lib/card-theme';
import { whatsappUrl } from '@/lib/contact';
import type { StampStyle } from '@/lib/stamp-icons';
import { LEDGER_LABELS, formatMoney, formatDate, formatDateTime, formatShortDate, plural } from '@/lib/format';
import { tr } from '@/lib/region';

interface Detail {
  membershipId: string;
  programName: string;
  programActive: boolean;
  kind: 'SELO' | 'VALOR';
  stampValueCents: number | null;
  leftoverCents: number;
  balance: number;
  goal: number;
  rewardsAvailable: number;
  unitLabel: string;
  unitLabelPlural: string;
  rewardDescription: string;
  tenant: BrandColors & StampStyle & { name: string; logoUrl: string | null; active: boolean; whatsapp: string | null };
  rules: { redeemWeekdaysText: string | null; redeemBlockedToday: string | null };
  firstVisitAt: string | null;
  marketingConsent: boolean | null;
  rewards: Array<{ id: string; description: string; status: string; unlockedAt: string; redeemedAt: string | null; redeemedStore: string | null }>;
  history: Array<{ id: string; type: string; quantity: number; amountCents: number | null; createdAt: string; storeName: string | null }>;
}

export default function Page() {
  return (
    <Suspense>
      <MembershipPage />
    </Suspense>
  );
}

/** Volta para a lista. Link fixo (e não histórico) porque o detalhe também abre direto, pela notificação. */
function BackLink() {
  return (
    <Link
      href="/"
      className="-ml-2 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-accent-600 transition-colors hover:bg-accent-100"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {tr('Seus cartões', 'Os seus cartões')}
    </Link>
  );
}

function MembershipPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = useSearchParams().get('novo') === '1';
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);

  useEffect(() => {
    api<Detail>(`/api/me/memberships/${id}`).then(setD).catch((e) => setError(errorMessage(e)));
  }, [id]);

  async function consent(value: boolean) {
    if (!d) return;
    setD({ ...d, marketingConsent: value });
    setConsentMsg(
      value
        ? tr(`Combinado! O ${d.tenant.name} poderá enviar promoções para você.`, `Combinado! O ${d.tenant.name} poderá enviar-lhe promoções.`)
        : null,
    );
    try {
      await api(`/api/me/memberships/${d.membershipId}/consent`, { method: 'PATCH', body: { marketingConsent: value } });
    } catch (e) {
      setD({ ...d, marketingConsent: null });
      setConsentMsg(null);
      setError(errorMessage(e));
    }
  }

  if (error)
    return (
      <div className="space-y-4 pt-2">
        <BackLink />
        <Alert>{error}</Alert>
      </div>
    );
  if (!d) return <FullPageSpinner />;

  const th = cardTheme(d.tenant);
  const available = d.rewards.filter((r) => r.status === 'DISPONIVEL');
  const redeemed = d.rewards.filter((r) => r.status === 'RESGATADA');
  const missing = Math.max(0, d.goal - d.balance);
  const { complete, shown } = cardDisplay({ balance: d.balance, goal: d.goal, rewardsAvailable: available.length });

  return (
    <>
      <div className="space-y-5 pt-2">
        <BackLink />
        {isNew && (
          <Alert kind="success">
            {tr(
              <>Pronto! Agora é só acumular a cada visita ao {d.tenant.name}.</>,
              <>Pronto! Agora basta acumular a cada visita ao {d.tenant.name}.</>,
            )}
          </Alert>
        )}

        <div
          className={cx('overflow-hidden rounded-3xl border-2 shadow-lg shadow-stone-900/10', complete && 'card-complete')}
          style={{ ...th.header, borderColor: complete ? th.accent : th.border }}
        >
          <div className="flex items-center gap-3 px-5 pt-5">
            <TenantAvatar name={d.tenant.name} logoUrl={d.tenant.logoUrl} color="rgba(255,255,255,0.25)" size={48} />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold">{d.tenant.name}</h1>
              <p className="truncate text-sm font-semibold opacity-90">{d.programName}</p>
              <p className="text-sm opacity-85">
                A cada {d.goal} {d.unitLabelPlural}: {d.rewardDescription}
              </p>
            </div>
          </div>
          <div className="mt-5 rounded-t-3xl bg-white p-5 text-stone-900">
            <div className="mb-4 flex items-baseline justify-between">
              <span className="text-4xl font-extrabold tabular-nums">
                {shown}
                <span className="text-xl text-stone-400">/{d.goal}</span>
              </span>
              {complete ? (
                <span className="text-sm font-semibold" style={{ color: th.accent }}>
                  🎉 Cartão completo!
                </span>
              ) : (
                <span className="text-sm text-stone-600">{missing === 0 ? 'Meta atingida!' : `Faltam ${plural(missing, d.unitLabel, d.unitLabelPlural)}`}</span>
              )}
            </div>
            <StampGrid
              filled={shown}
              goal={d.goal}
              color={th.accent}
              checkColor={th.accentFg}
              icon={d.tenant.stampIcon}
              imageUrl={d.tenant.stampImageUrl}
              size={d.goal > 15 ? 'sm' : 'md'}
              complete={complete}
            />
            {d.kind === 'VALOR' && d.stampValueCents && <LeftoverMeter d={d} color={th.accent} />}
            {complete ? (
              <p className="mt-4 rounded-xl px-3 py-2 text-center text-sm font-medium" style={{ background: `${th.accent}1A`, color: th.accent }}>
                {tr(
                  'Para resgatar, mostre seu QR ou informe seu telefone no caixa. O cartão recomeça depois do resgate.',
                  'Para resgatar, mostre o seu QR ou indique o seu telemóvel na caixa. O cartão recomeça depois do resgate.',
                )}
              </p>
            ) : (
              available.length > 0 && (
                <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-center text-sm font-medium text-emerald-800">
                  🎁 {rewardsLabel(available.length)}. {tr('Veja abaixo.', 'Veja em baixo.')}
                </p>
              )
            )}
          </div>
        </div>

        {d.tenant.whatsapp && d.tenant.active && (
          <a
            href={whatsappUrl(d.tenant.whatsapp, tr(`Olá! Sou cliente do ${d.tenant.name} e vim pelo Acumulaê.`, `Olá! Sou cliente do ${d.tenant.name} e venho pelo Acumulaê.`))}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-600/30 bg-white font-semibold text-emerald-700 shadow-sm transition-colors hover:bg-emerald-50"
          >
            <WhatsAppIcon className="h-5 w-5" />
            Falar no WhatsApp
          </a>
        )}

        {d.tenant.active && !d.programActive && (
          <Alert kind="info">
            {tr(
              'Este programa foi encerrado pelo estabelecimento. Recompensas já liberadas ainda podem ser usadas.',
              'Este programa foi encerrado pelo estabelecimento. As recompensas já desbloqueadas ainda podem ser usadas.',
            )}
          </Alert>
        )}
        {!d.tenant.active && (
          <Alert kind="warning">
            {tr(
              'O programa deste estabelecimento está pausado. Seu progresso continua guardado.',
              'O programa deste estabelecimento está em pausa. O seu progresso continua guardado.',
            )}
          </Alert>
        )}

        {/* RN-35: consentimento de marketing por estabelecimento, perguntado no app do cliente. */}
        {d.marketingConsent === null && (
          <Card>
            <p className="font-medium">
              Quer receber promoções do <strong>{d.tenant.name}</strong>?
            </p>
            <p className="mt-1 text-sm text-stone-600">
              {tr(
                'Só esse estabelecimento verá seu telefone para enviar ofertas. Você pode mudar isso quando quiser em Conta.',
                'Só esse estabelecimento verá o seu telemóvel para enviar ofertas. Pode mudar isto quando quiser em Conta.',
              )}
            </p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => consent(true)} style={{ background: th.accent, color: th.accentFg }}>
                Quero receber
              </Button>
              <Button size="sm" variant="secondary" onClick={() => consent(false)}>
                Agora não
              </Button>
            </div>
          </Card>
        )}
        {consentMsg && <Alert kind="success">{consentMsg}</Alert>}

        {available.length > 0 && (
          <Card className="border-emerald-200 bg-emerald-50">
            <h2 className="font-semibold text-emerald-900">🎉 {available.length === 1 ? 'Recompensa disponível' : `${available.length} recompensas disponíveis`}</h2>
            <ul className="mt-2 space-y-1 text-sm text-emerald-900">
              {available.map((r) => (
                <li key={r.id}>
                  {r.description} <span className="text-emerald-700">· {tr('liberada em', 'desbloqueada em')} {formatShortDate(r.unlockedAt)}</span>
                </li>
              ))}
            </ul>
            {d.rules.redeemBlockedToday ? (
              <p className="mt-3 text-sm text-amber-800">{d.rules.redeemBlockedToday}</p>
            ) : (
              <p className="mt-3 text-sm text-emerald-800">
                {tr(
                  'Para resgatar, mostre seu QR ou informe seu telefone no caixa.',
                  'Para resgatar, mostre o seu QR ou indique o seu telemóvel na caixa.',
                )}
              </p>
            )}
            <LinkButton href="/qr" variant="dark" className="mt-3 w-full">
              {tr('Mostrar meu QR', 'Mostrar o meu QR')}
            </LinkButton>
          </Card>
        )}

        <Card>
          <h2 className="mb-2 font-semibold">Regras</h2>
          <ul className="space-y-1 text-sm text-stone-700">
            {d.kind === 'VALOR' && d.stampValueCents && (
              <li>
                Cada {formatMoney(d.stampValueCents)} em compras vale 1 {d.unitLabel}. O que sobrar de uma compra fica guardado para a próxima.
              </li>
            )}
            <li>
              Meta: {d.goal} {d.unitLabelPlural} = {d.rewardDescription}.
            </li>
            {d.rules.redeemWeekdaysText && <li>Resgate permitido: {d.rules.redeemWeekdaysText}.</li>}
            {d.firstVisitAt && <li>Primeira visita em {formatDate(d.firstVisitAt)}.</li>}
          </ul>
        </Card>

        {redeemed.length > 0 && (
          <Card>
            <h2 className="mb-2 font-semibold">Recompensas resgatadas</h2>
            <ul className="space-y-1 text-sm text-stone-700">
              {redeemed.map((r) => (
                <li key={r.id}>
                  {r.description}: resgatada em {formatShortDate(r.redeemedAt)}
                  {r.redeemedStore ? ` no ${r.redeemedStore}` : ''}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <h2 className="mb-3 font-semibold">Histórico</h2>
          {d.history.length === 0 && <p className="text-sm text-stone-500">{tr('Nenhuma movimentação ainda.', 'Ainda sem movimentos.')}</p>}
          <ul className="divide-y divide-stone-100">
            {d.history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div>
                  <p className="font-medium">
                    {LEDGER_LABELS[h.type] ?? h.type}
                    {h.amountCents != null && <span className="font-normal text-stone-500"> · {formatMoney(Math.abs(h.amountCents))}</span>}
                  </p>
                  <p className="text-xs text-stone-500">
                    {formatDateTime(h.createdAt)}
                    {h.storeName ? ` · ${h.storeName}` : ''}
                  </p>
                </div>
                <HistoryAmount type={h.type} quantity={h.quantity} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

/** Programa por valor: barra do próximo selo com a sobra guardada. */
function LeftoverMeter({ d, color }: { d: Detail; color: string }) {
  const v = d.stampValueCents!;
  const pct = Math.min(100, (d.leftoverCents / v) * 100);
  return (
    <div className="mt-4 rounded-xl bg-stone-50 px-3 py-2.5">
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="font-medium text-stone-700">Próximo {d.unitLabel}</span>
        <span className="tabular-nums text-stone-500">
          {formatMoney(d.leftoverCents)} de {formatMoney(v)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-200">
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: color }} />
      </div>
      <p className="mt-1.5 text-xs text-stone-500">{leftoverLabel(d)}</p>
    </div>
  );
}

function HistoryAmount({ type, quantity }: { type: string; quantity: number }) {
  if (type === 'RESGATE') return <Badge color="green">Resgatada</Badge>;
  if (type === 'ESTORNO_RESGATE') return <Badge color="amber">Devolvida</Badge>;
  if (type === 'RECOMPENSA_LIBERADA') return <Badge color="brand">Ganhou!</Badge>;
  if (type === 'RECOMPENSA_CANCELADA') return <Badge color="red">Cancelada</Badge>;
  return <span className={quantity >= 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>{quantity >= 0 ? `+${quantity}` : quantity}</span>;
}
