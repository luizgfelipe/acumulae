'use client';

import { LayoutDashboard, LogOut, Store } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { QrScanner } from '@/components/qr-scanner';
import { Cart, PointsActions, ProductPicker, cartItems, cartTotals, overLimit } from '@/components/pos-points';
import { ProgressBar } from '@/components/stamps';
import { ThemeButton } from '@/components/theme-toggle';
import { Alert, Badge, Button, FullPageSpinner, Input, Modal, Spinner, TenantAvatar, cx } from '@/components/ui';
import { ApiError, errorMessage, newIdempotencyKey, staffApi } from '@/lib/api';
import { cardDisplay } from '@/lib/card-display';
import { MoneyInput } from '@/components/money-input';
import { formatMoney, formatTime, maskPhoneInput, plural } from '@/lib/format';
import { PointProduct, PointsInfo, pts } from '@/lib/points';
import { tr } from '@/lib/region';
import { staffLogout, useStaff } from '@/lib/staff';
import { amountLimit, convertAmount } from '@/lib/value';

/** Botões do cabeçalho (unidade, tema e sair): só o ícone no celular, ícone + texto a partir de `sm`. */
const HEADER_ICON_BASE = 'inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-stone-600 transition duration-150 motion-safe:active:scale-95';
const HEADER_ICON = `${HEADER_ICON_BASE} hover:bg-stone-100 hover:text-stone-900`;

interface ProgramView {
  programId: string;
  programName: string;
  programActive: boolean;
  /** SELO: lança selos. VALOR: lança o valor da compra. PONTOS: escolhe os produtos. */
  kind: 'SELO' | 'VALOR' | 'PONTOS';
  points: PointsInfo | null;
  /** Programa por pontos: produtos ativos. */
  products: PointProduct[];
  /** Programa por pontos: pode lançar os pontos do cartão antigo deste cliente. */
  migration: { maxPoints: number } | null;
  stampValueCents: number | null;
  carryOverExcess: boolean;
  balance: number;
  /** Programa por valor: centavos guardados para o próximo selo. */
  leftoverCents: number;
  goal: number;
  rewardsAvailable: number;
  unitLabel: string;
  unitLabelPlural: string;
  rewardDescription: string;
  maxPerEntry: number;
  maxAmountPerEntryCents: number | null;
  rewards: { id: string; description: string; unlockedAt: string }[];
  redeem: { allowed: boolean; reason: string | null };
}

interface CustomerView {
  customerRef: string;
  source: 'QR_PESSOAL' | 'TELEFONE';
  name: string;
  firstVisit: boolean;
  /** Um item por programa ativo (e programas encerrados com recompensa a usar). */
  programs: ProgramView[];
}

interface Recent {
  id: string;
  type: 'CREDITO' | 'RESGATE' | 'MIGRACAO';
  /** Programa por pontos: desconto do resgate. */
  discountCents: number | null;
  quantity: number;
  /** Programa por valor: valor da compra. */
  amountCents: number | null;
  source: string;
  createdAt: string;
  customerName: string;
  staffName: string | null;
  reversed: boolean;
}

type Mode = { kind: 'home' } | { kind: 'scan' } | { kind: 'phone' } | { kind: 'customer'; view: CustomerView } | { kind: 'checkout' };

interface Flash {
  kind: 'success' | 'error';
  title: string;
  detail?: string;
  /** Fica na tela até o atendente fechar (ex.: quanto cobrar depois do desconto). */
  keep?: boolean;
}

export default function PosPage() {
  const router = useRouter();
  const { me } = useStaff('caixa', { needStore: true });
  const [mode, setMode] = useState<Mode>({ kind: 'home' });
  const [flash, setFlash] = useState<Flash | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);

  const loadRecent = useCallback(() => {
    staffApi<Recent[]>('/api/pos/recent').then(setRecent).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (me?.context?.storeId) loadRecent();
  }, [me, loadRecent]);

  useEffect(() => {
    if (!flash || flash.keep) return;
    const t = setTimeout(() => setFlash(null), flash.kind === 'success' ? 4000 : 6000);
    return () => clearTimeout(t);
  }, [flash]);

  const done = useCallback(
    (f: Flash) => {
      setFlash(f);
      setMode({ kind: 'home' });
      loadRecent();
    },
    [loadRecent],
  );

  if (!me?.context?.storeId) return <FullPageSpinner />;
  const ctx = me.context;
  const suspended = ctx.tenantStatus !== 'ACTIVE';

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col bg-stone-50 dark:bg-canvas">
      <header className="flex items-center gap-3 border-b border-stone-200 bg-surface px-4 py-3">
        <TenantAvatar name={ctx.tenantName} logoUrl={ctx.logoUrl} color={ctx.primaryColor} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold leading-tight">{ctx.tenantName}</p>
          <p className="truncate text-xs text-stone-500">
            {ctx.storeName} · {me.user.name.split(' ')[0]}
          </p>
        </div>
        {ctx.role === 'MANAGER' && (
          <Link
            href="/painel"
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-accent-600/20 bg-accent-100/60 px-3 text-sm font-semibold text-accent-700 transition duration-150 hover:border-accent-600/40 hover:bg-accent-100 motion-safe:active:scale-[0.97]"
          >
            <LayoutDashboard className="h-4.5 w-4.5" aria-hidden />
            Painel
          </Link>
        )}
        <div className="flex shrink-0 items-center">
          <Link href="/caixa/unidade" aria-label="Trocar de unidade" title="Trocar de unidade" className={HEADER_ICON}>
            <Store className="h-5 w-5" aria-hidden />
            <span className="hidden sm:inline">Unidade</span>
          </Link>
          <ThemeButton className={HEADER_ICON} />
          <button
            onClick={async () => {
              await staffLogout();
              router.replace('/caixa/entrar');
            }}
            aria-label="Sair"
            title="Sair"
            className={cx(HEADER_ICON_BASE, 'hover:bg-red-50 hover:text-red-700')}
          >
            <LogOut className="h-5 w-5" aria-hidden />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </header>

      <main className="flex-1 space-y-4 p-4">
        {suspended && (
          <Alert>
            {tr(
              'Este estabelecimento está suspenso. Lançamentos e resgates estão bloqueados. Fale com o suporte do Acumulaê.',
              'Este estabelecimento está suspenso. Registos e resgates estão bloqueados. Contacte o suporte do Acumulaê.',
            )}
          </Alert>
        )}
        {flash && (!flash.keep || mode.kind === 'home') && (
          <div
            className={cx(
              'rounded-2xl px-5 py-4 text-white shadow-lg',
              flash.kind === 'success' ? 'bg-emerald-600' : 'bg-red-600',
            )}
            role="status"
          >
            <p className="text-lg font-bold">{flash.title}</p>
            {flash.detail && <p className="text-sm opacity-90">{flash.detail}</p>}
            {flash.keep && (
              <button type="button" onClick={() => setFlash(null)} className="mt-2 rounded-lg bg-white/20 px-3 py-1.5 text-sm font-semibold hover:bg-white/30">
                OK
              </button>
            )}
          </div>
        )}

        {mode.kind === 'home' && (
          <>
            <div className="grid gap-3">
              <Button size="xl" onClick={() => setMode({ kind: 'scan' })} disabled={suspended}>
                <QrIcon /> Ler cliente
              </Button>
              <div className="grid grid-cols-2 gap-3">
                <Button size="lg" variant="secondary" className="h-16" onClick={() => setMode({ kind: 'phone' })} disabled={suspended}>
                  {tr('Buscar por telefone', 'Procurar por telemóvel')}
                </Button>
                <Button size="lg" variant="dark" className="h-16" onClick={() => setMode({ kind: 'checkout' })} disabled={suspended}>
                  Gerar QR
                </Button>
              </div>
            </div>
            <RecentList items={recent} />
          </>
        )}

        {mode.kind === 'scan' && <ScanStep onBack={() => setMode({ kind: 'home' })} onFound={(view) => setMode({ kind: 'customer', view })} />}
        {mode.kind === 'phone' && <PhoneStep onBack={() => setMode({ kind: 'home' })} onFound={(view) => setMode({ kind: 'customer', view })} onCheckout={() => setMode({ kind: 'checkout' })} />}
        {mode.kind === 'customer' && <CustomerStep view={mode.view} onBack={() => setMode({ kind: 'home' })} onDone={done} />}
        {mode.kind === 'checkout' && <CheckoutStep onBack={() => setMode({ kind: 'home' })} onDone={done} />}
      </main>
    </div>
  );
}

function QrIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2v2h-2zM18 14h2v2h-2z" />
    </svg>
  );
}

function StepHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <button onClick={onBack} className="rounded-lg px-2 py-1 text-2xl leading-none text-stone-600 hover:bg-stone-200 transition-colors" aria-label="Voltar">
        ←
      </button>
      <h2 className="text-lg font-bold">{title}</h2>
    </div>
  );
}

// ───────────── Fluxo A: ler QR pessoal ─────────────

function ScanStep({ onBack, onFound }: { onBack: () => void; onFound: (v: CustomerView) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState('');
  const [attempt, setAttempt] = useState(0);

  async function resolve(qr: string) {
    setBusy(true);
    setError(null);
    try {
      onFound(await staffApi<CustomerView>('/api/pos/customers/resolve-qr', { method: 'POST', body: { qr: qr.trim() } }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      setAttempt((a) => a + 1); // reinicia o leitor
    }
  }

  return (
    <div className="space-y-4">
      <StepHeader title="Ler QR do cliente" onBack={onBack} />
      <p className="text-sm text-stone-600">
        {tr('Peça para o cliente abrir o app e tocar em “Meu QR”.', 'Peça ao cliente para abrir a app e tocar em “O meu QR”.')}
      </p>
      {busy ? (
        <div className="grid aspect-square w-full max-w-sm place-items-center rounded-2xl bg-stone-200 text-brand-600">
          <Spinner className="h-10 w-10" />
        </div>
      ) : (
        <QrScanner key={attempt} onResult={resolve} />
      )}
      {error && <Alert>{error}</Alert>}
      <details className="text-sm text-stone-600">
        <summary className="cursor-pointer">{tr('Digitar/colar o código manualmente', 'Escrever/colar o código manualmente')}</summary>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (manual) resolve(manual);
          }}
        >
          <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="AC1...." />
          <Button type="submit" variant="secondary">
            OK
          </Button>
        </form>
      </details>
    </div>
  );
}

// ───────────── Fluxo A': telefone ─────────────

function PhoneStep({ onBack, onFound, onCheckout }: { onBack: () => void; onFound: (v: CustomerView) => void; onCheckout: () => void }) {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<{ msg: string; notFound: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onFound(await staffApi<CustomerView>('/api/pos/customers', { query: { phone } }));
    } catch (err) {
      setError({ msg: errorMessage(err), notFound: err instanceof ApiError && err.code === 'CUSTOMER_NOT_FOUND' });
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <StepHeader title={tr('Buscar por telefone', 'Procurar por telemóvel')} onBack={onBack} />
      <form onSubmit={search} className="space-y-3">
        <Input
          autoFocus
          value={phone}
          onChange={(e) => setPhone(maskPhoneInput(e.target.value))}
          inputMode="tel"
          placeholder={tr('(47) 9 9999-9999', '912 345 678')}
          className="h-14 text-xl"
        />
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={phone.replace(/\D/g, '').length < tr(10, 9)}>
          {tr('Buscar', 'Procurar')}
        </Button>
      </form>
      {error && (
        <Alert kind={error.notFound ? 'warning' : 'error'}>
          {error.msg}
          {error.notFound && (
            <Button size="sm" variant="dark" className="mt-3 w-full" onClick={onCheckout}>
              Gerar QR temporário
            </Button>
          )}
        </Alert>
      )}
    </div>
  );
}

// ───────────── Cliente identificado: lançar / resgatar ─────────────

/** Seletor de programa (só aparece quando há mais de um). */
function ProgramPicker({
  programs,
  value,
  onChange,
}: {
  programs: { programId: string; programName: string; programActive: boolean; rewardsAvailable?: number }[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (programs.length <= 1) return null;
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-stone-700">Programa</p>
      <div className="flex flex-wrap gap-2">
        {programs.map((p) => (
          <button
            key={p.programId}
            type="button"
            onClick={() => onChange(p.programId)}
            className={cx(
              'rounded-xl border px-3 py-2 text-sm font-semibold',
              value === p.programId ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-surface text-stone-700',
            )}
          >
            {p.programName}
            {!p.programActive && ' (encerrado)'}
            {!!p.rewardsAvailable && <span className="ml-1.5 rounded-full bg-emerald-500 px-1.5 text-xs text-white">{p.rewardsAvailable}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Quantos selos seriam descartados num programa que não guarda o excedente. */
function discardPreview(p: ProgramView, qty: number) {
  if (p.carryOverExcess) return 0;
  const total = p.balance + qty;
  return total >= p.goal ? total % p.goal : 0;
}

/** Prévia do lançamento por valor: quantos selos a compra fecha e o que fica guardado. */
function ValuePreview({
  c,
  amount,
  conv,
  overMax,
}: {
  c: ProgramView;
  amount: number | null;
  conv: { stamps: number; leftover: number } | null;
  overMax: boolean;
}) {
  if (overMax) {
    return (
      <div className="mt-3">
        <Alert>
          {tr(
            <>O valor máximo por lançamento é {formatMoney(amountLimit(c.maxAmountPerEntryCents))}. Confira o valor digitado.</>,
            <>O valor máximo por registo é {formatMoney(amountLimit(c.maxAmountPerEntryCents))}. Verifique o valor introduzido.</>,
          )}
        </Alert>
      </div>
    );
  }
  if (!amount || !conv) {
    return <p className="mt-3 text-center text-sm text-stone-500">{formatMoney(c.stampValueCents!)} = 1 {c.unitLabel}</p>;
  }
  const completes = Math.floor((c.balance + conv.stamps) / c.goal);
  return (
    <div className="mt-3 rounded-xl bg-stone-50 px-4 py-3 text-center">
      <p className="text-lg font-bold text-stone-900">
        {conv.stamps > 0 ? `+${plural(conv.stamps, c.unitLabel, c.unitLabelPlural)}` : `Nenhum ${c.unitLabel} ainda`}
      </p>
      <p className="text-sm text-stone-600">
        {c.leftoverCents > 0 && <>Com os {formatMoney(c.leftoverCents)} guardados. </>}
        {conv.leftover > 0 ? `Ficam ${formatMoney(conv.leftover)} para a próxima compra.` : 'Não sobra nada para a próxima.'}
      </p>
      {completes > 0 && (
        <p className="mt-1 text-sm font-semibold text-emerald-700">
          🎉 {completes === 1 ? 'Completa o cartão!' : `Completa ${completes} cartões!`}
        </p>
      )}
    </div>
  );
}

function CustomerStep({ view, onBack, onDone }: { view: CustomerView; onBack: () => void; onDone: (f: Flash) => void }) {
  const initial = view.programs.find((p) => p.programActive) ?? view.programs[0];
  const [programId, setProgramId] = useState(initial?.programId ?? '');
  const [qty, setQty] = useState(1);
  /** Programa por valor: valor da compra em centavos. */
  const [amount, setAmount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRedeem, setConfirmRedeem] = useState(false);
  /** Lançar selo com recompensa disponível pede confirmação: o mais comum é o cliente querer usar a recompensa. */
  const [confirmCredit, setConfirmCredit] = useState(false);
  const [redeemQty, setRedeemQty] = useState(1);
  const creditKey = useRef(newIdempotencyKey());
  const redeemKey = useRef(newIdempotencyKey());
  const c = view.programs.find((p) => p.programId === programId) ?? initial;

  if (!c) {
    return (
      <div className="space-y-4">
        <StepHeader title="Cliente" onBack={onBack} />
        <Alert kind="warning">Este estabelecimento não tem programa ativo. Ative um programa no painel.</Alert>
      </div>
    );
  }

  const byValue = c.kind === 'VALOR' && !!c.stampValueCents;
  // Por valor: prévia de quantos selos a compra fecha, somada à sobra do cliente.
  const conv = byValue && amount ? convertAmount(amount, c.leftoverCents, c.stampValueCents!) : null;
  const stampsToAdd = byValue ? (conv?.stamps ?? 0) : qty;
  const overMax = byValue && !!amount && amount > amountLimit(c.maxAmountPerEntryCents);
  const canLaunch = !byValue || (!!amount && !overMax);
  const launchVerb = tr('Lançar', 'Registar');
  const launchLabel = byValue ? `${launchVerb} ${formatMoney(amount ?? 0)}` : `${launchVerb} ${plural(qty, c.unitLabel, c.unitLabelPlural)}`;
  const discard = discardPreview(c, stampsToAdd);
  const canRedeem = c.rewardsAvailable > 0 && c.redeem.allowed;
  const { complete, shown } = cardDisplay(c);

  function openRedeem() {
    setConfirmCredit(false);
    setRedeemQty(1);
    redeemKey.current = newIdempotencyKey();
    setConfirmRedeem(true);
  }

  function selectProgram(id: string) {
    setProgramId(id);
    setQty(1);
    setAmount(null);
    setError(null);
    creditKey.current = newIdempotencyKey();
  }

  async function launch() {
    setBusy(true);
    setError(null);
    try {
      const r = await staffApi<{ stamps: number; rewardsUnlocked: number; discarded: number; card: ProgramView }>('/api/pos/credits', {
        method: 'POST',
        headers: { 'Idempotency-Key': creditKey.current },
        body: { customerRef: view.customerRef, programId: c.programId, ...(byValue ? { amountCents: amount } : { quantity: qty }) },
      });
      const stamps = plural(r.stamps, c.unitLabel, c.unitLabelPlural);
      const parts = [
        byValue ? (r.stamps > 0 ? `+${stamps}` : `Nenhum ${c.unitLabel} ainda`) : null,
        r.rewardsUnlocked > 0 ? tr(`🎉 Recompensa liberada: ${c.rewardDescription}!`, `🎉 Recompensa desbloqueada: ${c.rewardDescription}!`) : null,
        r.discarded > 0 ? `${plural(r.discarded, c.unitLabel, c.unitLabelPlural)} além da meta descartado(s).` : null,
        `Agora: ${r.card.balance}/${r.card.goal}`,
        byValue && r.card.leftoverCents > 0 ? `${formatMoney(r.card.leftoverCents)} guardados` : null,
      ];
      onDone({
        kind: 'success',
        title: byValue ? `${formatMoney(amount ?? 0)} para ${view.name}` : `+${stamps} para ${view.name}`,
        detail: [view.programs.length > 1 ? c.programName : null, ...parts].filter(Boolean).join(' · '),
      });
    } catch (e) {
      setConfirmCredit(false);
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  async function redeem() {
    setBusy(true);
    setError(null);
    try {
      const r = await staffApi<{ redeemed: number; rewards: { description: string }[] }>('/api/pos/redemptions', {
        method: 'POST',
        headers: { 'Idempotency-Key': redeemKey.current },
        body: { customerRef: view.customerRef, programId: c.programId, quantity: redeemQty },
      });
      onDone({
        kind: 'success',
        title: r.redeemed === 1 ? 'Recompensa utilizada' : `${r.redeemed} recompensas utilizadas`,
        detail: `${r.redeemed}× ${r.rewards[0]?.description ?? c.rewardDescription} para ${view.name}`,
      });
    } catch (e) {
      setConfirmRedeem(false);
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <StepHeader title="Cliente" onBack={onBack} />
      <div className="rounded-2xl border border-stone-200 bg-surface p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-2xl font-bold">{view.name}</p>
            <p className="text-sm text-stone-500">
              {view.source === 'TELEFONE'
                ? tr('Encontrado pelo telefone: confirme o nome com o cliente.', 'Encontrado pelo telemóvel: confirme o nome com o cliente.')
                : 'QR pessoal lido'}
            </p>
          </div>
          {view.firstVisit && <Badge color="brand">Primeira visita</Badge>}
        </div>

        <div className="mt-4">
          <ProgramPicker programs={view.programs} value={c.programId} onChange={selectProgram} />
        </div>

        {c.points && (
          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-sm text-stone-600">{view.programs.length > 1 ? c.programName : 'Saldo'}</span>
            <span className="text-xl font-bold tabular-nums">{pts(c.balance)}</span>
          </div>
        )}
        <div className={cx('mt-4 space-y-2', c.points && 'hidden')}>
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-stone-600">{view.programs.length > 1 ? c.programName : 'Progresso'}</span>
            <span className="text-xl font-bold tabular-nums">
              {complete && <span className="mr-2 text-sm font-semibold text-emerald-700">Cartão completo</span>}
              {shown}/{c.goal}
            </span>
          </div>
          <ProgressBar value={shown} max={c.goal} color={complete ? '#059669' : '#F26419'} />
          {byValue && (
            <p className="text-sm text-stone-600">
              {c.leftoverCents > 0 ? (
                <>
                  <strong className="tabular-nums">{formatMoney(c.leftoverCents)}</strong> guardados · faltam{' '}
                  <span className="tabular-nums">{formatMoney(c.stampValueCents! - c.leftoverCents)}</span> para o próximo {c.unitLabel}
                </>
              ) : (
                <>
                  {formatMoney(c.stampValueCents!)} = 1 {c.unitLabel}
                </>
              )}
            </p>
          )}
        </div>
      </div>

      {c.points && (
        <PointsActions
          key={c.programId}
          c={{ ...c, points: c.points }}
          customerRef={view.customerRef}
          customerName={view.name}
          byPhone={view.source === 'TELEFONE'}
          onDone={onDone}
        />
      )}

      {/* Com recompensa disponível, usar a recompensa é a ação principal. */}
      {c.rewardsAvailable > 0 && (
        <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-5 text-emerald-950">
          <p className="text-sm font-medium text-emerald-800">
            {c.rewardsAvailable === 1 ? '1 recompensa disponível' : `${c.rewardsAvailable} recompensas disponíveis`}
          </p>
          <p className="text-xl font-bold">🎁 {c.rewardDescription}</p>
          {c.redeem.allowed ? (
            <Button size="xl" variant="success" className="mt-4 w-full" onClick={openRedeem}>
              Utilizar recompensa
            </Button>
          ) : (
            <div className="mt-3">
              <Alert kind="warning">{c.redeem.reason}</Alert>
            </div>
          )}
        </div>
      )}

      {c.points ? null : c.programActive ? (
        <div className="rounded-2xl border border-stone-200 bg-surface p-5">
          {byValue ? (
            <>
              <label htmlFor="purchase" className="mb-3 block text-sm font-medium text-stone-700">
                Valor da compra
              </label>
              <MoneyInput
                id="purchase"
                autoFocus
                cents={amount}
                onCents={(v) => {
                  setAmount(v);
                  creditKey.current = newIdempotencyKey();
                }}
                className="h-16 text-3xl font-extrabold"
              />
              <ValuePreview c={c} amount={amount} conv={conv} overMax={overMax} />
            </>
          ) : (
            <>
              <p className="mb-3 text-sm font-medium text-stone-700">Quantidade de {c.unitLabelPlural}</p>
              <div className="flex items-center justify-center gap-4">
                <Button variant="secondary" size="lg" className="w-16 text-2xl" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1}>
                  −
                </Button>
                <span className="w-16 text-center text-5xl font-extrabold tabular-nums">{qty}</span>
                <Button
                  variant="secondary"
                  size="lg"
                  className="w-16 text-2xl"
                  onClick={() => setQty((q) => Math.min(c.maxPerEntry, q + 1))}
                  disabled={qty >= c.maxPerEntry}
                >
                  +
                </Button>
              </div>
            </>
          )}
          {discard > 0 && (
            <div className="mt-4">
              <Alert kind="warning">
                Este programa não guarda o excedente: o cliente ganha a recompensa e {plural(discard, c.unitLabel, c.unitLabelPlural)}{' '}
                {discard === 1 ? 'será descartado' : 'serão descartados'}.
              </Alert>
            </div>
          )}
          <Button
            size={canRedeem ? 'lg' : 'xl'}
            variant={canRedeem ? 'secondary' : undefined}
            className="mt-4 w-full"
            loading={busy && !confirmRedeem}
            disabled={!canLaunch}
            onClick={() => (canRedeem ? setConfirmCredit(true) : launch())}
          >
            {launchLabel}
          </Button>
        </div>
      ) : (
        <Alert kind="info">
          {tr(
            <>O programa &quot;{c.programName}&quot; foi encerrado: não aceita novos lançamentos, mas as recompensas já liberadas podem ser usadas.</>,
            <>O programa &quot;{c.programName}&quot; foi encerrado: não aceita novos registos, mas as recompensas já desbloqueadas podem ser usadas.</>,
          )}
        </Alert>
      )}

      {error && <Alert>{error}</Alert>}

      <Modal open={confirmCredit} onClose={() => !busy && setConfirmCredit(false)} title={tr('Lançar sem usar a recompensa?', 'Registar sem usar a recompensa?')}>
        <div className="space-y-3 text-stone-700">
          <p>
            <strong>{view.name}</strong> tem {c.rewardsAvailable === 1 ? '1 recompensa disponível' : `${c.rewardsAvailable} recompensas disponíveis`}:{' '}
            <strong>{c.rewardDescription}</strong>.
          </p>
          <p className="text-sm text-stone-500">
            {tr(
              <>Se o cliente veio usar a recompensa, toque em &quot;Utilizar recompensa&quot;. A recompensa continua guardada se você só lançar.</>,
              <>Se o cliente veio usar a recompensa, toque em &quot;Utilizar recompensa&quot;. Se só registar, a recompensa continua guardada.</>,
            )}
          </p>
        </div>
        <div className="mt-5 grid gap-3">
          <Button size="lg" variant="success" className="w-full" onClick={openRedeem} disabled={busy}>
            Utilizar recompensa
          </Button>
          <Button size="lg" variant="secondary" className="w-full" onClick={launch} loading={busy && confirmCredit}>
            {tr(<>Só l{launchLabel.slice(1)}</>, <>Só r{launchLabel.slice(1)}</>)}
          </Button>
        </div>
      </Modal>

      <Modal open={confirmRedeem} onClose={() => setConfirmRedeem(false)} title="Utilizar recompensa">
        <div className="space-y-2 text-stone-700">
          <p>
            Cliente: <strong>{view.name}</strong>
          </p>
          <p>
            Recompensa: <strong>{c.rewards[0]?.description ?? c.rewardDescription}</strong>
            {view.programs.length > 1 && <span className="text-stone-500"> ({c.programName})</span>}
          </p>
          <p className="text-sm text-stone-500">
            {c.rewardsAvailable === 1 ? '1 disponível' : `${c.rewardsAvailable} disponíveis`}. Quantas o cliente vai usar agora?
          </p>
        </div>
        <div className="my-4 flex items-center justify-center gap-4">
          <Button variant="secondary" size="lg" className="w-14 text-2xl" onClick={() => setRedeemQty((q) => Math.max(1, q - 1))} disabled={redeemQty <= 1}>
            −
          </Button>
          <span className="w-12 text-center text-4xl font-extrabold tabular-nums">{redeemQty}</span>
          <Button
            variant="secondary"
            size="lg"
            className="w-14 text-2xl"
            onClick={() => setRedeemQty((q) => Math.min(c.rewardsAvailable, q + 1))}
            disabled={redeemQty >= c.rewardsAvailable}
          >
            +
          </Button>
        </div>
        {view.source === 'TELEFONE' && (
          <Alert kind="warning">
            {tr(
              'Cliente encontrado pelo telefone: confirme o nome dele antes de entregar.',
              'Cliente encontrado pelo telemóvel: confirme o nome antes de entregar.',
            )}
          </Alert>
        )}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={() => setConfirmRedeem(false)}>
            Cancelar
          </Button>
          <Button variant="success" onClick={redeem} loading={busy}>
            Confirmar {redeemQty > 1 ? `(${redeemQty})` : ''}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

// ───────────── Fluxo B: QR temporário ─────────────

interface CheckoutToken {
  id: string;
  url: string;
  quantity: number;
  amountCents: number | null;
  expiresAt: string;
  programName: string;
}

/** "R$ 45,00" no programa por valor (os selos só saem no uso); senão a quantidade de selos ou pontos. */
const tokenLabel = (t: CheckoutToken) => (t.quantity === 0 && t.amountCents != null ? formatMoney(t.amountCents) : `+${t.quantity}`);

function CheckoutStep({ onBack, onDone }: { onBack: () => void; onDone: (f: Flash) => void }) {
  const [qty, setQty] = useState(1);
  const [amount, setAmount] = useState<number | null>(null);
  /** Programa por pontos: produtos da compra. */
  const [cart, setCart] = useState<Cart>({});
  const [programs, setPrograms] = useState<ProgramView[] | null>(null);
  const [programId, setProgramId] = useState('');
  const [token, setToken] = useState<CheckoutToken | null>(null);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    staffApi<ProgramView[]>('/api/pos/programs')
      .then((ps) => {
        setPrograms(ps);
        setProgramId(ps[0]?.programId ?? '');
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const selected = programs?.find((p) => p.programId === programId) ?? null;
  const byValue = selected?.kind === 'VALOR';
  const byPoints = selected?.kind === 'PONTOS';
  const cartTotal = cartTotals(selected?.products ?? [], cart);
  const overMax = byValue && !!amount && amount > amountLimit(selected?.maxAmountPerEntryCents);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      setToken(
        await staffApi<CheckoutToken>('/api/pos/checkout-tokens', {
          method: 'POST',
          body: { programId: programId || undefined, ...(byPoints ? { items: cartItems(cart) } : byValue ? { amountCents: amount } : { quantity: qty }) },
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // RN-45: acompanha o token até ser usado.
  useEffect(() => {
    if (!token) return;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const s = await staffApi<{ status: string; customerName: string | null }>(`/api/pos/checkout-tokens/${token.id}`);
        if (s.status === 'USED') {
          onDone({ kind: 'success', title: `Creditado para ${s.customerName}`, detail: `${tokenLabel(token)} via QR temporário` });
          return;
        }
        if (s.status === 'EXPIRED') {
          setToken(null);
          setError('O QR expirou. Gere um novo se precisar.');
          return;
        }
      } catch {
        /* tenta de novo */
      }
      if (!stop) setTimeout(tick, 1500);
    };
    const t = setTimeout(tick, 1500);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [token, onDone]);

  useEffect(() => {
    if (!token) return;
    const update = () => setLeft(Math.max(0, Math.round((new Date(token.expiresAt).getTime() - Date.now()) / 1000)));
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [token]);

  async function cancel() {
    if (token) await staffApi(`/api/pos/checkout-tokens/${token.id}`, { method: 'DELETE' }).catch(() => undefined);
    onBack();
  }

  if (token) {
    const mm = String(Math.floor(left / 60)).padStart(1, '0');
    const ss = String(left % 60).padStart(2, '0');
    return (
      <div className="space-y-4 text-center">
        <StepHeader title={`QR temporário · ${tokenLabel(token)}`} onBack={cancel} />
        <p className="text-stone-600">{tr('Peça para o cliente apontar a câmera do celular.', 'Peça ao cliente para apontar a câmara do telemóvel.')}</p>
        <div className="mx-auto w-fit theme-light rounded-3xl border-4 border-stone-900 bg-white p-4">
          <QRCodeSVG value={token.url} size={280} level="M" marginSize={0} />
        </div>
        <p className="flex items-center justify-center gap-2 text-stone-600">
          <Spinner className="h-4 w-4" /> {tr('Aguardando o cliente…', 'A aguardar o cliente…')} expira em {mm}:{ss}
        </p>
        <Button variant="secondary" onClick={cancel} className="w-full">
          Cancelar QR
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <StepHeader title="Gerar QR temporário" onBack={onBack} />
      <p className="text-sm text-stone-600">
        {tr(
          'O cliente escaneia com a câmera do celular. Se ainda não tiver conta, ele se cadastra na hora e recebe o crédito.',
          'O cliente lê o código com a câmara do telemóvel. Se ainda não tiver conta, regista-se no momento e recebe o crédito.',
        )}
      </p>
      <div className="rounded-2xl border border-stone-200 bg-surface p-5">
        {programs && programs.length > 1 && (
          <div className="mb-4">
            <ProgramPicker
              programs={programs}
              value={programId}
              onChange={(id) => {
                setProgramId(id);
                setAmount(null);
                setQty(1);
                setCart({});
              }}
            />
          </div>
        )}
        {programs && programs.length === 0 && (
          <div className="mb-4">
            <Alert kind="warning">Nenhum programa ativo. Ative um programa no painel.</Alert>
          </div>
        )}
        {byPoints ? (
          <ProductPicker key={programId} products={selected!.products} cart={cart} onChange={setCart} />
        ) : byValue ? (
          <>
            <label htmlFor="checkout-amount" className="mb-3 block text-sm font-medium text-stone-700">
              Valor da compra
            </label>
            <MoneyInput id="checkout-amount" cents={amount} onCents={setAmount} className="h-16 text-3xl font-extrabold" />
            {overMax ? (
              <div className="mt-3">
                <Alert>
                  {tr('O valor máximo por lançamento é ', 'O valor máximo por registo é ')}
                  {formatMoney(amountLimit(selected?.maxAmountPerEntryCents))}.
                </Alert>
              </div>
            ) : (
              <p className="mt-3 text-center text-sm text-stone-500">
                {formatMoney(selected!.stampValueCents!)} = 1 {selected!.unitLabel}.{' '}
                {tr(
                  <>Os {selected!.unitLabelPlural} saem na hora, somados ao que o cliente já tem guardado.</>,
                  <>Os {selected!.unitLabelPlural} são atribuídos no momento, somados ao que o cliente já tem guardado.</>,
                )}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="mb-3 text-sm font-medium text-stone-700">Quantidade</p>
            <div className="flex items-center justify-center gap-4">
              <Button variant="secondary" size="lg" className="w-16 text-2xl" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1}>
                −
              </Button>
              <span className="w-16 text-center text-5xl font-extrabold tabular-nums">{qty}</span>
              <Button variant="secondary" size="lg" className="w-16 text-2xl" onClick={() => setQty((q) => Math.min(100, q + 1))}>
                +
              </Button>
            </div>
          </>
        )}
        <Button size="xl" variant="dark" className="mt-4 w-full" onClick={generate} loading={busy} disabled={byPoints ? !cartTotal.count || overLimit(cartTotal.amountCents) : byValue && (!amount || overMax)}>
          Gerar QR
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

function RecentList({ items }: { items: Recent[] }) {
  if (!items.length) return null;
  return (
    <section className="rounded-2xl border border-stone-200 bg-surface">
      <h3 className="border-b border-stone-100 px-4 py-3 text-sm font-semibold text-stone-700">{tr('Últimos lançamentos desta unidade', 'Últimos registos desta unidade')}</h3>
      <ul className="divide-y divide-stone-100">
        {items.map((r) => (
          <li key={r.id} className={cx('flex items-center justify-between px-4 py-2.5 text-sm', r.reversed && 'opacity-50 line-through')}>
            <span>
              <span className="font-medium">{r.customerName}</span>
              <span className="text-stone-500"> · {formatTime(r.createdAt)}{r.staffName ? ` · ${r.staffName.split(' ')[0]}` : ''}</span>
            </span>
            {r.discountCents != null ? (
              <Badge color="green">{formatMoney(r.discountCents)} de desconto</Badge>
            ) : r.type === 'RESGATE' ? (
              <Badge color="green">Resgate</Badge>
            ) : (
              <span className="text-right">
                {r.type === 'MIGRACAO' && <span className="mr-2 text-stone-500">Cartão antigo</span>}
                {r.amountCents != null && <span className="mr-2 text-stone-500 tabular-nums">{formatMoney(r.amountCents)}</span>}
                <span className="font-semibold text-emerald-700 tabular-nums">+{r.quantity}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
