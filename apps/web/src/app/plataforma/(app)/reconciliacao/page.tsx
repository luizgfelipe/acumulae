'use client';

import { useState } from 'react';
import { Alert, Button, Card, FullPageSpinner, Modal, Select } from '@/components/ui';
import { errorMessage, staffApi } from '@/lib/api';
import { plural } from '@/lib/format';
import { TenantRow } from '@/lib/platform';
import { useLoad } from '@/lib/use-load';

interface Mismatch {
  membershipId: string;
  cachedBalance: number;
  ledgerBalance: number;
  cachedRewards: number;
  ledgerRewards: number;
  rewardsTable: number;
  cachedLeftoverCents: number;
  ledgerLeftoverCents: number;
}

interface Result {
  checked: number;
  mismatches: Mismatch[];
  fixed: boolean;
}

export default function ReconcilePage() {
  const tenants = useLoad(() => staffApi<TenantRow[]>('/api/platform/tenants'), []);
  const [tenantId, setTenantId] = useState('');
  const [busy, setBusy] = useState<'check' | 'fix' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [confirmFix, setConfirmFix] = useState(false);

  async function run(fix: boolean) {
    setBusy(fix ? 'fix' : 'check');
    setError(null);
    setConfirmFix(false);
    try {
      setResult(await staffApi<Result>('/api/platform/reconcile', { method: 'POST', query: { tenantId, fix: fix ? 'true' : undefined } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (tenants.error) return <Alert>{tenants.error}</Alert>;
  if (!tenants.data) return <FullPageSpinner />;
  const scope = tenantId ? (tenants.data.find((t) => t.id === tenantId)?.name ?? 'o estabelecimento') : 'todos os estabelecimentos';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Reconciliação de saldos</h1>
        <p className="text-stone-600">
          Confere o saldo guardado em cada cartão com a soma das movimentações. As movimentações são a fonte da verdade; o saldo guardado é só um atalho.
        </p>
      </div>

      <Card className="space-y-4">
        <div className="max-w-md space-y-1.5">
          <span className="block text-sm font-medium text-stone-700">Onde conferir</span>
          <Select
            value={tenantId}
            onChange={(e) => {
              setTenantId(e.target.value);
              setResult(null);
            }}
            aria-label="Onde conferir"
          >
            <option value="">Todos os estabelecimentos</option>
            {tenants.data.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </div>
        <Button onClick={() => run(false)} loading={busy === 'check'} disabled={busy !== null}>
          Conferir
        </Button>
        <p className="text-xs text-stone-500">Conferir só lê os dados. Nada é alterado até você pedir a correção.</p>
      </Card>

      {error && <Alert>{error}</Alert>}

      {result && (
        <Card className="space-y-4">
          {result.mismatches.length === 0 ? (
            <Alert kind="success">Tudo certo: {plural(result.checked, 'cartão conferido', 'cartões conferidos')}, nenhuma divergência.</Alert>
          ) : result.fixed ? (
            <Alert kind="success">
              {plural(result.mismatches.length, 'cartão corrigido', 'cartões corrigidos')} de {result.checked}: o saldo guardado agora bate com as movimentações.
              Confira de novo para confirmar.
            </Alert>
          ) : (
            <Alert kind="warning">
              {plural(result.mismatches.length, 'cartão com divergência', 'cartões com divergência')} em {result.checked} conferidos.
            </Alert>
          )}

          {result.mismatches.length > 0 && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-stone-200 text-xs tracking-wide text-stone-500 uppercase">
                    <tr>
                      <th className="py-2 pr-4 font-semibold">Cartão</th>
                      <th className="py-2 pr-4 font-semibold">Saldo (guardado → movimentações)</th>
                      <th className="py-2 pr-4 font-semibold">Recompensas (guardado → movimentações / tabela)</th>
                      <th className="py-2 font-semibold">Sobra em centavos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 tabular-nums">
                    {result.mismatches.map((m) => (
                      <tr key={m.membershipId}>
                        <td className="py-2 pr-4 font-mono text-xs">{m.membershipId}</td>
                        <td className="py-2 pr-4">
                          <Pair from={m.cachedBalance} to={m.ledgerBalance} />
                        </td>
                        <td className="py-2 pr-4">
                          <Pair from={m.cachedRewards} to={m.ledgerRewards} /> / {m.rewardsTable}
                        </td>
                        <td className="py-2">
                          <Pair from={m.cachedLeftoverCents} to={m.ledgerLeftoverCents} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!result.fixed && (
                <div className="space-y-2">
                  <Button variant="danger" onClick={() => setConfirmFix(true)} disabled={busy !== null}>
                    Corrigir divergências
                  </Button>
                  <p className="text-xs text-stone-500">
                    A correção regrava o saldo, as recompensas e a sobra guardados com a soma das movimentações. Diferença entre as movimentações e a tabela de
                    recompensas não é corrigida por aqui: precisa de análise.
                  </p>
                </div>
              )}
            </>
          )}
        </Card>
      )}

      <Modal open={confirmFix} onClose={() => setConfirmFix(false)} title="Corrigir divergências?">
        <p className="text-sm text-stone-700">
          O saldo guardado dos cartões com divergência em <strong>{scope}</strong> será regravado com a soma das movimentações. Os clientes passam a ver o
          valor corrigido na hora, e os valores anteriores não ficam guardados.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmFix(false)}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => run(true)} loading={busy === 'fix'}>
            Corrigir
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** Mostra o par de valores e destaca quando diferem. */
function Pair({ from, to }: { from: number; to: number }) {
  return (
    <span className={from === to ? 'text-stone-500' : 'font-semibold text-red-700'}>
      {from} → {to}
    </span>
  );
}
