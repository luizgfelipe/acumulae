'use client';

import { Archive, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ProgressBar, StampGrid } from '@/components/stamps';
import { Alert, Badge, Button, Card, FullPageSpinner, LinkButton, Modal, Switch, TenantAvatar, cx } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { cardDisplay, leftoverLabel, pointsProgress, rewardsLabel } from '@/lib/card-display';
import { WhatsAppIcon } from '@/components/whatsapp-icon';
import { BrandColors, cardTheme } from '@/lib/card-theme';
import { whatsappUrl } from '@/lib/contact';
import type { StampStyle } from '@/lib/stamp-icons';
import { LEDGER_LABELS, formatMoney, formatDate, formatDateTime, formatShortDate, plural } from '@/lib/format';
import { PointItem, PointProduct, PointsInfo, itemsLabel, pointsRule, pointsStatus, pts } from '@/lib/points';
import { tr } from '@/lib/region';

interface Detail {
  membershipId: string;
  programName: string;
  programActive: boolean;
  kind: 'SELO' | 'VALOR' | 'PONTOS';
  points: PointsInfo | null;
  /** Programa por pontos: o que dá pontos. */
  products: PointProduct[];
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
  archivedAt: string | null;
  rewards: Array<{ id: string; description: string; status: string; unlockedAt: string; redeemedAt: string | null; redeemedStore: string | null }>;
  history: Array<{ id: string; type: string; quantity: number; amountCents: number | null; discountCents: number | null; items: PointItem[] | null; createdAt: string; storeName: string | null }>;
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
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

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

  async function restore() {
    if (!d) return;
    setRestoring(true);
    try {
      await api(`/api/me/memberships/${d.membershipId}/archive`, { method: 'PATCH', body: { archived: false } });
      setD({ ...d, archivedAt: null });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRestoring(false);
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
        {d.archivedAt && (
          <Alert kind="info">
            <div className="flex items-center justify-between gap-3">
              <span>
                {tr(
                  'Este cartão está arquivado. Seu progresso continua guardado.',
                  'Este cartão está arquivado. O seu progresso continua guardado.',
                )}
              </span>
              <Button size="sm" variant="secondary" className="shrink-0" loading={restoring} onClick={restore}>
                Restaurar
              </Button>
            </div>
          </Alert>
        )}
        {isNew && (
          <Alert kind="success">
            {tr(
              <>Pronto! Agora é só acumular a cada visita ao {d.tenant.name}.</>,
              <>Pronto! Agora basta acumular a cada visita ao {d.tenant.name}.</>,
            )}
          </Alert>
        )}

        <div
          className={cx('theme-light overflow-hidden rounded-3xl border-2 shadow-lg shadow-black/10', complete && 'card-complete')}
          style={{ ...th.header, borderColor: complete ? th.accent : th.border }}
        >
          <div className="flex items-center gap-3 px-5 pt-5">
            <TenantAvatar name={d.tenant.name} logoUrl={d.tenant.logoUrl} color={th.avatar} size={48} />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold">{d.tenant.name}</h1>
              <p className="truncate text-sm font-semibold opacity-90">{d.programName}</p>
              <p className="text-sm opacity-85">
                {d.points ? `Cada ponto vale ${formatMoney(d.points.valueCents)} de desconto` : `A cada ${d.goal} ${d.unitLabelPlural}: ${d.rewardDescription}`}
              </p>
            </div>
          </div>
          <div className="mt-5 rounded-t-3xl bg-white p-5 text-stone-900">
            {d.points && <PointsBalance p={d.points} balance={d.balance} color={th.accent} />}
            <div className={cx('mb-4 flex items-baseline justify-between', d.points && 'hidden')}>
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
            {!d.points && (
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
            )}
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
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-600/30 bg-surface font-semibold text-emerald-700 shadow-sm transition-colors hover:bg-emerald-50"
          >
            <WhatsAppIcon className="h-5 w-5" />
            Falar no WhatsApp
          </a>
        )}

        {d.tenant.active && !d.programActive && (
          <Alert kind="info">
            {tr(
            d.points
              ? 'Este programa foi encerrado pelo estabelecimento. Seus pontos ainda podem ser usados.'
              : 'Este programa foi encerrado pelo estabelecimento. Recompensas já liberadas ainda podem ser usadas.',
            d.points
              ? 'Este programa foi encerrado pelo estabelecimento. Os seus pontos ainda podem ser usados.'
              : 'Este programa foi encerrado pelo estabelecimento. As recompensas já desbloqueadas ainda podem ser usadas.',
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
            {d.points ? (
              <>
                <li>{pointsRule(d.points.valueCents, d.points.minPoints)}</li>
                <li>Compra com desconto de pontos não dá pontos novos.</li>
              </>
            ) : (
              <li>
                Meta: {d.goal} {d.unitLabelPlural} = {d.rewardDescription}.
              </li>
            )}
            {d.rules.redeemWeekdaysText && <li>Resgate permitido: {d.rules.redeemWeekdaysText}.</li>}
            {d.firstVisitAt && <li>Primeira visita em {formatDate(d.firstVisitAt)}.</li>}
          </ul>
        </Card>

        {d.programActive && d.products.length > 0 && (
          <Card>
            <h2 className="mb-2 font-semibold">O que dá pontos</h2>
            <ul className="divide-y divide-stone-100 text-sm">
              {d.products.map((p) => (
                <li key={p.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span>
                    {p.name} <span className="text-stone-500 tabular-nums">· {formatMoney(p.priceCents)}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{pts(p.points)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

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
                  {!!h.items?.length && <p className="text-xs text-stone-600">{itemsLabel(h.items)}</p>}
                  {h.discountCents != null && <p className="text-xs text-stone-600">{formatMoney(Math.abs(h.discountCents))} de desconto</p>}
                  <p className="text-xs text-stone-500">
                    {formatDateTime(h.createdAt)}
                    {h.storeName ? ` · ${h.storeName}` : ''}
                  </p>
                </div>
                <HistoryAmount type={h.discountCents != null ? 'PONTOS' : h.type} quantity={h.quantity} />
              </li>
            ))}
          </ul>
        </Card>

        {!d.archivedAt && (
          <Button variant="ghost" className="w-full text-stone-500" onClick={() => setArchiveOpen(true)}>
            <Archive className="h-4.5 w-4.5" aria-hidden />
            Arquivar cartão
          </Button>
        )}
      </div>

      {archiveOpen && <ArchiveModal d={d} rewards={available.length} onClose={() => setArchiveOpen(false)} />}
    </>
  );
}

/**
 * Confirma o arquivamento: o cartão sai da carteira, mas saldo e recompensas continuam. Quem recebe
 * promoções do estabelecimento escolhe aqui se quer desligá-las junto (vale para todos os cartões dele lá).
 */
function ArchiveModal({ d, rewards, onClose }: { d: Detail; rewards: number; onClose: () => void }) {
  const router = useRouter();
  const [disablePromotions, setDisablePromotions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const receivesPromotions = d.marketingConsent === true;

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      await api(`/api/me/memberships/${d.membershipId}/archive`, {
        method: 'PATCH',
        body: { archived: true, disablePromotions: receivesPromotions && disablePromotions },
      });
      router.push('/');
    } catch (e) {
      setError(errorMessage(e));
      setLoading(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Arquivar cartão?">
      <div className="space-y-4">
        <p className="-mt-2 text-sm text-stone-600">
          {tr(
            <>
              O cartão do <strong>{d.tenant.name}</strong> sai da sua carteira e vai para Arquivados. Nada é apagado: se você voltar e ganhar{' '}
              {d.unitLabelPlural}, ele reaparece de onde parou.
            </>,
            <>
              O cartão do <strong>{d.tenant.name}</strong> sai da sua carteira e vai para Arquivados. Nada é apagado: se voltar e ganhar{' '}
              {d.unitLabelPlural}, ele reaparece onde ficou.
            </>,
          )}
        </p>
        {rewards > 0 && (
          <Alert kind="warning">
            {rewardsLabel(rewards)} {tr('neste cartão. Dá para resgatar mesmo com ele arquivado.', 'neste cartão. Pode resgatar mesmo com ele arquivado.')}
          </Alert>
        )}
        {receivesPromotions && (
          <div className="flex items-center gap-3 rounded-xl border border-stone-200 px-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{tr('Desabilitar promoções do estabelecimento?', 'Desativar promoções do estabelecimento?')}</p>
              <p className="text-xs text-stone-500">
                {tr(
                  `O ${d.tenant.name} deixa de enviar ofertas para você. Dá para religar em Conta.`,
                  `O ${d.tenant.name} deixa de lhe enviar ofertas. Pode voltar a ligar em Conta.`,
                )}
              </p>
            </div>
            <Switch
              checked={disablePromotions}
              onChange={setDisablePromotions}
              label={tr('Desabilitar promoções do estabelecimento', 'Desativar promoções do estabelecimento')}
            />
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-2">
          <Button variant="dark" className="h-11" loading={loading} onClick={submit}>
            Arquivar
          </Button>
          <Button variant="ghost" className="h-11" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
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

/** Saldo do programa por pontos: quantos pontos, quanto valem e o progresso até poder começar a usar. */
function PointsBalance({ p, balance, color }: { p: PointsInfo; balance: number; color: string }) {
  const ready = balance > 0 && p.missing === 0;
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-4xl font-extrabold tabular-nums">
          {balance} <span className="text-xl font-semibold text-stone-500">{balance === 1 ? 'ponto' : 'pontos'}</span>
        </span>
        <span className="text-lg font-semibold tabular-nums">= {formatMoney(p.balanceCents)}</span>
      </div>
      {!!p.minPoints && !ready && (
        <div className="mt-3">
          <ProgressBar value={Math.round(pointsProgress(p, balance) * 100)} max={100} color={color} />
        </div>
      )}
      {ready ? (
        <p className="mt-4 rounded-xl px-3 py-2 text-center text-sm font-medium" style={{ background: `${color}1A`, color }}>
          {tr(
            'Use como desconto: mostre seu QR ou informe seu telefone no caixa.',
            'Use como desconto: mostre o seu QR ou indique o seu telemóvel na caixa.',
          )}
        </p>
      ) : (
        <p className="mt-2 text-sm text-stone-600">{pointsStatus(p, balance)}</p>
      )}
    </>
  );
}

function HistoryAmount({ type, quantity }: { type: string; quantity: number }) {
  if (type === 'RESGATE') return <Badge color="green">Resgatada</Badge>;
  if (type === 'ESTORNO_RESGATE') return <Badge color="amber">Devolvida</Badge>;
  if (type === 'RECOMPENSA_LIBERADA') return <Badge color="brand">Ganhou!</Badge>;
  if (type === 'RECOMPENSA_CANCELADA') return <Badge color="red">Cancelada</Badge>;
  return <span className={quantity >= 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>{quantity >= 0 ? `+${quantity}` : quantity}</span>;
}
