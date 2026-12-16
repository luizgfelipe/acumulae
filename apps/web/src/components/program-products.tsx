'use client';

import { FormEvent, useState } from 'react';
import { MoneyInput } from './money-input';
import { Alert, Badge, Button, Card, Field, Input, Modal, Spinner } from './ui';
import { errorMessage, staffApi } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { PointProduct, pts } from '@/lib/points';
import { tr } from '@/lib/region';
import { useLoad } from '@/lib/use-load';

type Product = PointProduct & { active: boolean };
type Draft = { id: string | null; name: string; priceCents: number | null; points: number | null; active: boolean };

const EMPTY: Draft = { id: null, name: '', priceCents: null, points: null, active: true };

/** Quanto da compra volta para o cliente em desconto: "6,3%". */
function returnRate(points: number, pointValueCents: number, priceCents: number) {
  return `${((points * pointValueCents * 100) / priceCents).toFixed(1).replace('.', ',')}%`;
}

/** Programa por pontos: produtos que dão pontos. Mudanças valem só para as próximas compras. */
export function ProgramProducts({ programId, pointValueCents }: { programId: string; pointValueCents: number }) {
  const url = `/api/admin/programs/${programId}/products`;
  const { data, error, setData } = useLoad(() => staffApi<Product[]>(url), [url]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function open(d: Draft) {
    setFormError(null);
    setDraft(d);
  }

  async function run(fn: () => Promise<Product[]>) {
    setBusy(true);
    setFormError(null);
    try {
      setData(await fn());
      setDraft(null);
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { id, ...body } = draft;
    if (!body.priceCents) return setFormError(tr('Informe o preço do produto.', 'Indique o preço do produto.'));
    if (!body.points) return setFormError(tr('Informe quantos pontos o produto dá.', 'Indique quantos pontos o produto dá.'));
    run(() => staffApi<Product[]>(id ? `${url}/${id}` : url, { method: id ? 'PUT' : 'POST', body }));
  }

  return (
    <Card className="max-w-2xl">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Produtos que dão pontos</h2>
          <p className="text-sm text-stone-600">
            {tr('O caixa escolhe os produtos da compra e o app soma os pontos.', 'O operador escolhe os produtos da compra e a app soma os pontos.')}
          </p>
        </div>
        <Button size="sm" className="shrink-0" onClick={() => open(EMPTY)}>
          + Produto
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data && !error && <Spinner className="mx-auto h-6 w-6" />}
      {data?.length === 0 && (
        <Alert kind="warning">
          {tr('Cadastre pelo menos um produto: sem produtos, o caixa não consegue lançar pontos.', 'Registe pelo menos um produto: sem produtos, a caixa não consegue registar pontos.')}
        </Alert>
      )}
      {!!data?.length && (
        <ul className="divide-y divide-stone-100">
          {data.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className={p.active ? 'font-medium' : 'font-medium text-stone-400'}>
                  {p.name} {!p.active && <Badge>Desativado</Badge>}
                </p>
                <p className="text-sm text-stone-500 tabular-nums">
                  {formatMoney(p.priceCents)} · {pts(p.points)} · retorno de {returnRate(p.points, pointValueCents, p.priceCents)}
                </p>
              </div>
              <Button size="sm" variant="secondary" aria-label={`Editar ${p.name}`} onClick={() => open(p)}>
                Editar
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!draft} onClose={() => !busy && setDraft(null)} title={draft?.id ? 'Editar produto' : 'Novo produto'}>
        {draft && (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Nome" hint='Ex.: "Copo pequeno".'>
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required maxLength={80} autoFocus />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Preço">
                <MoneyInput cents={draft.priceCents} onCents={(v) => setDraft({ ...draft, priceCents: v })} required />
              </Field>
              <Field label="Pontos">
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100000}
                  value={draft.points ?? ''}
                  onChange={(e) => setDraft({ ...draft, points: e.target.value ? Number(e.target.value) : null })}
                  required
                />
              </Field>
            </div>
            {!!draft.priceCents && !!draft.points && (
              <p className="rounded-xl bg-stone-50 px-3 py-2 text-sm text-stone-700">
                {pts(draft.points)} {draft.points === 1 ? 'vale' : 'valem'} {formatMoney(draft.points * pointValueCents)}: o cliente recebe de volta{' '}
                <strong>{returnRate(draft.points, pointValueCents, draft.priceCents)}</strong> do preço em desconto.
              </p>
            )}
            {draft.id && (
              <label className="flex items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-brand-600"
                  checked={draft.active}
                  onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
                />
                {tr('Aparece no caixa e para o cliente', 'Aparece na caixa e para o cliente')}
              </label>
            )}
            {draft.id && <p className="text-xs text-stone-500">{tr('As mudanças valem para as próximas compras.', 'As alterações aplicam-se às próximas compras.')} Os pontos já ganhos não mudam.</p>}
            {formError && <Alert>{formError}</Alert>}
            <div className="flex flex-wrap justify-end gap-2">
              {draft.id && (
                <Button
                  type="button"
                  variant="ghost"
                  className="mr-auto text-red-700"
                  disabled={busy}
                  onClick={() => run(() => staffApi<Product[]>(`${url}/${draft.id}`, { method: 'DELETE' }))}
                >
                  {tr('Excluir', 'Eliminar')}
                </Button>
              )}
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setDraft(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={busy}>
                {tr('Salvar', 'Guardar')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}
