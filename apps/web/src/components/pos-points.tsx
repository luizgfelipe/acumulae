'use client';

import { useRef, useState } from 'react';
import { MoneyInput } from './money-input';
import { Alert, Button, Field, Input, Modal, cx } from './ui';
import { errorMessage, newIdempotencyKey, staffApi } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { PointProduct, PointsInfo, pointsDiscount, pts } from '@/lib/points';
import { tr } from '@/lib/region';
import { MAX_AMOUNT_PER_ENTRY_CENTS } from '@/lib/value';

/** Quantidade escolhida de cada produto (só os maiores que zero). */
export type Cart = Record<string, number>;

const MAX_QTY = 99;
/** A partir de quantos produtos aparece a busca. */
const SEARCH_FROM = 9;

export const cartItems = (cart: Cart) => Object.entries(cart).map(([productId, quantity]) => ({ productId, quantity }));

export function cartTotals(products: PointProduct[], cart: Cart) {
  return products.reduce(
    (t, p) => {
      const n = cart[p.id] ?? 0;
      return { points: t.points + p.points * n, amountCents: t.amountCents + p.priceCents * n, count: t.count + n };
    },
    { points: 0, amountCents: 0, count: 0 },
  );
}

/** Compra acima do teto de proteção por lançamento (o mesmo da API). */
export const overLimit = (amountCents: number) => amountCents > MAX_AMOUNT_PER_ENTRY_CENTS;

function OverLimitAlert() {
  return (
    <Alert>
      {tr('O valor máximo por lançamento é ', 'O valor máximo por registo é ')}
      {formatMoney(MAX_AMOUNT_PER_ENTRY_CENTS)}.
    </Alert>
  );
}

/** Produtos do programa com − e +, e o total de pontos da compra. */
export function ProductPicker({ products, cart, onChange }: { products: PointProduct[]; cart: Cart; onChange: (cart: Cart) => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLocaleLowerCase();
  const visible = q ? products.filter((p) => p.name.toLocaleLowerCase().includes(q)) : products;
  const total = cartTotals(products, cart);

  function set(id: string, n: number) {
    const next = { ...cart };
    if (n > 0) next[id] = Math.min(MAX_QTY, n);
    else delete next[id];
    onChange(next);
  }

  if (!products.length) {
    return (
      <Alert kind="warning">
        {tr(
          'Nenhum produto cadastrado neste programa. O gestor cadastra em Painel → Programas.',
          'Nenhum produto registado neste programa. O gestor regista-os em Painel → Programas.',
        )}
      </Alert>
    );
  }

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-stone-700">Produtos da compra</p>
      {products.length >= SEARCH_FROM && (
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr('Buscar produto', 'Procurar produto')}
          aria-label={tr('Buscar produto', 'Procurar produto')}
          className="mb-2"
        />
      )}
      <ul className="divide-y divide-stone-100">
        {visible.map((p) => {
          const n = cart[p.id] ?? 0;
          return (
            <li key={p.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className={cx('font-medium', n > 0 ? 'text-stone-900' : 'text-stone-700')}>{p.name}</p>
                <p className="text-sm text-stone-500 tabular-nums">
                  {formatMoney(p.priceCents)} · {pts(p.points)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="secondary" className="w-11 px-0 text-xl" onClick={() => set(p.id, n - 1)} disabled={n === 0} aria-label={`Tirar 1 ${p.name}`}>
                  −
                </Button>
                <span className={cx('w-8 text-center text-xl font-bold tabular-nums', n === 0 && 'text-stone-400')} aria-live="polite">
                  {n}
                </span>
                <Button
                  variant="secondary"
                  className="w-11 px-0 text-xl"
                  onClick={() => set(p.id, n + 1)}
                  disabled={n >= MAX_QTY}
                  aria-label={`Adicionar 1 ${p.name}`}
                >
                  +
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {visible.length === 0 && <p className="py-4 text-center text-sm text-stone-500">Nenhum produto encontrado.</p>}
      <div className="mt-2 flex items-baseline justify-between rounded-xl bg-stone-50 px-4 py-3">
        <span className="text-sm text-stone-600 tabular-nums">
          {total.count} {total.count === 1 ? 'item' : 'itens'} · {formatMoney(total.amountCents)}
        </span>
        <span className="text-xl font-extrabold tabular-nums">{pts(total.points)}</span>
      </div>
      {overLimit(total.amountCents) && (
        <div className="mt-2">
          <OverLimitAlert />
        </div>
      )}
    </div>
  );
}

interface PointsProgram {
  programId: string;
  programName: string;
  programActive: boolean;
  balance: number;
  points: PointsInfo;
  products: PointProduct[];
  migration: { maxPoints: number } | null;
  redeem: { allowed: boolean; reason: string | null };
}

interface Done {
  kind: 'success';
  title: string;
  detail?: string;
  keep?: boolean;
}

/** Cliente identificado num programa por pontos: lançar produtos, usar os pontos e trazer o cartão antigo. */
export function PointsActions({
  c,
  customerRef,
  customerName,
  byPhone,
  onDone,
}: {
  c: PointsProgram;
  customerRef: string;
  customerName: string;
  /** Encontrado pelo telefone: pede para conferir o nome antes do desconto. */
  byPhone: boolean;
  onDone: (f: Done) => void;
}) {
  const [cart, setCart] = useState<Cart>({});
  const [modal, setModal] = useState<'redeem' | 'migrate' | null>(null);
  /** Total da compra no resgate: começa com a soma dos produtos, e o caixa inclui o que mais houver. */
  const [purchase, setPurchase] = useState<number | null>(null);
  /** Pontos que o cliente quer usar: null = todos os que couberem na compra; 0 = campo vazio. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [oldPoints, setOldPoints] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newIdempotencyKey());

  const total = cartTotals(c.products, cart);
  const { missing, minPoints, valueCents, balanceCents } = c.points;
  const canUse = c.balance > 0 && missing === 0 && c.redeem.allowed;
  /** Máximo de pontos que cabe nesta compra. */
  const max = purchase ? pointsDiscount(c.balance, purchase, valueCents).points : 0;
  /** Mínimo por uso; se a compra nem comporta o mínimo, não há desconto possível. */
  const min = minPoints ?? 1;
  const fits = max >= min && !overLimit(purchase ?? 0);
  const using = chosen ?? max;
  const amountError = using > max ? `Nesta compra dá para usar até ${pts(max)}.` : using < min ? `Use pelo menos ${pts(min)}.` : null;
  const d = purchase && using >= min && using <= max && !overLimit(purchase) ? pointsDiscount(using, purchase, valueCents) : null;

  function open(m: 'redeem' | 'migrate') {
    key.current = newIdempotencyKey();
    setError(null);
    if (m === 'redeem') {
      setPurchase(total.amountCents || null);
      setChosen(null);
    } else setOldPoints(null);
    setModal(m);
  }

  function close() {
    if (busy) return;
    key.current = newIdempotencyKey();
    setError(null);
    setModal(null);
  }

  async function post<T>(path: string, body: object, done: (r: T) => Done) {
    setBusy(true);
    setError(null);
    try {
      const r = await staffApi<T>(`/api/pos/${path}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: { customerRef, programId: c.programId, ...body },
      });
      onDone(done(r));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const launch = () =>
    post<{ stamps: number; card: { balance: number } }>('credits', { items: cartItems(cart) }, (r) => ({
      kind: 'success',
      title: `+${pts(r.stamps)} para ${customerName}`,
      detail: `Compra de ${formatMoney(total.amountCents)} · Saldo: ${pts(r.card.balance)}`,
    }));

  const redeem = () =>
    post<{ pointsUsed: number; discountCents: number; toPayCents: number; card: { balance: number } }>(
      'points/redemptions',
      { purchaseCents: purchase, points: d?.points, pointValueCents: valueCents },
      (r) => ({
        kind: 'success',
        keep: true,
        title: r.toPayCents > 0 ? `Cobrar ${formatMoney(r.toPayCents)}` : 'Compra paga com pontos',
        detail: `Desconto de ${formatMoney(r.discountCents)} (${pts(r.pointsUsed)}) para ${customerName} · Saldo: ${pts(r.card.balance)}`,
      }),
    );

  const migrate = () =>
    post<{ points: number; card: { balance: number } }>('points/migrations', { points: oldPoints }, (r) => ({
      kind: 'success',
      title: `+${pts(r.points)} do cartão antigo para ${customerName}`,
      detail: `Saldo: ${pts(r.card.balance)}`,
    }));

  const errorBox = error && <Alert>{error}</Alert>;

  return (
    <>
      {c.programActive ? (
        <div className="rounded-2xl border border-stone-200 bg-surface p-5">
          <ProductPicker
            products={c.products}
            cart={cart}
            onChange={(v) => {
              setCart(v);
              key.current = newIdempotencyKey();
            }}
          />
          {c.products.length > 0 && (
            <Button size="xl" className="mt-4 w-full" onClick={launch} loading={busy && !modal} disabled={!total.count || overLimit(total.amountCents)}>
              {total.count ? `${tr('Lançar', 'Registar')} ${pts(total.points)}` : 'Escolha os produtos'}
            </Button>
          )}
        </div>
      ) : (
        <Alert kind="info">
          {tr(
            <>O programa &quot;{c.programName}&quot; foi encerrado: não aceita novos lançamentos, mas os pontos do cliente ainda podem ser usados.</>,
            <>O programa &quot;{c.programName}&quot; foi encerrado: não aceita novos registos, mas os pontos do cliente ainda podem ser usados.</>,
          )}
        </Alert>
      )}

      {c.balance > 0 && (
        <div className={cx('rounded-2xl border p-5', canUse ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-stone-200 bg-surface')}>
          <p className="font-semibold">
            {pts(c.balance)} = {formatMoney(balanceCents)} de desconto
          </p>
          {missing > 0 ? (
            <p className="mt-1 text-sm text-stone-600">
              O mínimo é usar {minPoints} pontos por compra. {missing === 1 ? 'Falta' : 'Faltam'} {pts(missing)}.
            </p>
          ) : c.redeem.allowed ? (
            <Button size="lg" variant="success" className="mt-3 w-full" onClick={() => open('redeem')} disabled={busy}>
              Usar pontos nesta compra
            </Button>
          ) : (
            <div className="mt-3">
              <Alert kind="warning">{c.redeem.reason}</Alert>
            </div>
          )}
        </div>
      )}

      {c.migration && (
        <Button variant="ghost" className="w-full" onClick={() => open('migrate')} disabled={busy}>
          {tr('Lançar pontos do cartão antigo', 'Registar pontos do cartão antigo')}
        </Button>
      )}

      {!modal && errorBox}

      <Modal open={modal === 'redeem'} onClose={close} title="Usar pontos nesta compra">
        <div className="space-y-4">
          <Field label="Total da compra" hint="Com todos os itens, inclusive os que não dão pontos.">
            <MoneyInput
              cents={purchase}
              onCents={(v) => {
                setPurchase(v);
                key.current = newIdempotencyKey();
              }}
              className="h-16 text-3xl font-extrabold"
              autoFocus
            />
          </Field>
          {fits && (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field
                  label="Pontos a usar"
                  hint={`O cliente tem ${pts(c.balance)}. Nesta compra, ${min === max ? `só ${max}` : `de ${min} a ${max}`}.`}
                  error={amountError}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={min}
                    max={max}
                    value={using || ''}
                    onChange={(e) => {
                      setChosen(Math.max(0, Math.floor(Number(e.target.value) || 0)));
                      key.current = newIdempotencyKey();
                    }}
                  />
                </Field>
              </div>
              <Button
                variant="secondary"
                className="mb-[1.375rem] shrink-0"
                disabled={using === max}
                onClick={() => {
                  setChosen(null);
                  key.current = newIdempotencyKey();
                }}
              >
                Usar todos
              </Button>
            </div>
          )}
          {/* Fica na tela mesmo com a quantidade inválida, para a janela não mudar de altura enquanto se digita. */}
          {fits && (
            <dl className="space-y-1.5 rounded-xl bg-stone-50 px-4 py-3 text-sm tabular-nums">
              <Line label="Saldo depois" value={d ? pts(c.balance - d.points) : '—'} />
              <Line label="Desconto" value={d ? `− ${formatMoney(d.discountCents)}` : '—'} />
              <div className="flex items-baseline justify-between border-t border-stone-200 pt-2">
                <dt className="font-semibold">Cliente paga</dt>
                <dd className="text-2xl font-extrabold">{d ? formatMoney(d.toPayCents) : '—'}</dd>
              </div>
            </dl>
          )}
          {overLimit(purchase ?? 0) && <OverLimitAlert />}
          {!!purchase && max < min && (
            <Alert kind="warning">
              {min > 1
                ? `O mínimo é usar ${pts(min)}: a compra precisa ser de pelo menos ${formatMoney(min * valueCents)}.`
                : `A compra é menor que o valor de 1 ponto (${formatMoney(valueCents)}).`}
            </Alert>
          )}
          <p className="text-sm text-stone-500">
            {tr(
              'Compra com desconto de pontos não dá pontos novos: não lance os produtos depois.',
              'Uma compra com desconto de pontos não dá pontos novos: não registe os produtos depois.',
            )}
          </p>
          {byPhone && (
            <Alert kind="warning">
              {tr(
                'Cliente encontrado pelo telefone: confirme o nome antes de dar o desconto.',
                'Cliente encontrado pelo telemóvel: confirme o nome antes de dar o desconto.',
              )}
            </Alert>
          )}
          {errorBox}
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={close} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="success" onClick={redeem} loading={busy} disabled={!d}>
              Confirmar
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={modal === 'migrate'} onClose={close} title="Pontos do cartão antigo">
        {c.migration && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (oldPoints) migrate();
            }}
          >
            <p className="text-sm text-stone-600">
              Para <strong>{customerName}</strong>, sem compra. Só pode ser feito uma vez por cliente e{' '}
              {tr('fica registrado com o seu nome.', 'fica registado com o seu nome.')}
            </p>
            <Field label="Pontos" hint={`Até ${c.migration.maxPoints} por cliente.`}>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={c.migration.maxPoints}
                value={oldPoints ?? ''}
                onChange={(e) => {
                  setOldPoints(e.target.value ? Number(e.target.value) : null);
                  key.current = newIdempotencyKey();
                }}
                autoFocus
                required
              />
            </Field>
            {!!oldPoints && <p className="text-sm text-stone-600">Valem {formatMoney(oldPoints * valueCents)} de desconto.</p>}
            {errorBox}
            <div className="grid grid-cols-2 gap-3">
              <Button type="button" variant="secondary" onClick={close} disabled={busy}>
                Cancelar
              </Button>
              <Button type="submit" loading={busy} disabled={!oldPoints}>
                {tr('Lançar', 'Registar')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-stone-600">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}
