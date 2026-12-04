'use client';

import { Download, Lock } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MONTHS, Segment, StoreOption, segmentQuery } from '@/lib/announcements';
import { errorMessage, staffApi } from '@/lib/api';
import { tr } from '@/lib/region';
import { usePanel } from './panel-context';
import { StorePicker } from './send-notification';
import { Alert, Button, Field, Modal, Select } from './ui';

/**
 * Exportar clientes (CSV) na tela de Clientes: todos, os aniversariantes de um mês ou os inativos, com a
 * unidade e a opção de trazer só quem aceita promoções. Sem o recurso no plano, o botão explica como liberar.
 */
export function ExportCustomersButton() {
  const { plan } = usePanel();
  const [open, setOpen] = useState(false);
  if (!plan) return null;
  const locked = !plan.features.customerExport;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {locked ? <Lock className="h-4 w-4" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
        Exportar
      </Button>
      {open && (locked ? <LockedModal onClose={() => setOpen(false)} /> : <ExportModal onClose={() => setOpen(false)} />)}
    </>
  );
}

function LockedModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="Exportar clientes">
      <div className="space-y-4">
        <p className="text-sm text-stone-700">
          {tr(
            'Exportar os clientes numa planilha (CSV), com filtro de aniversariantes e inativos, está disponível a partir do plano Profissional.',
            'Exportar os clientes numa folha de cálculo (CSV), com filtro de aniversariantes e inativos, está disponível a partir do plano Profissional.',
          )}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
          <Link href="/painel/plano" className="inline-flex h-11 items-center justify-center rounded-xl bg-brand-600 px-4 font-semibold text-white transition-colors hover:bg-brand-strong">
            {tr('Ver meu plano', 'Ver o meu plano')}
          </Link>
        </div>
      </div>
    </Modal>
  );
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const [type, setType] = useState<Segment['type']>('all');
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [days, setDays] = useState(30);
  const [storeId, setStoreId] = useState('');
  const [promotions, setPromotions] = useState(false);
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    staffApi<Array<StoreOption & { status: string }>>('/api/admin/stores')
      .then((r) => setStores(r.filter((s) => s.status === 'ACTIVE').map(({ id, name }) => ({ id, name }))))
      .catch(() => setStores([]));
  }, []);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      // Garante a sessão renovada antes de o navegador baixar o arquivo (o download não renova sozinho).
      await staffApi('/api/admin/plan');
      const segment: Segment = type === 'birthdays' ? { type, month } : type === 'inactive' ? { type, days } : { type: 'all' };
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(segmentQuery(segment, storeId))) qs.set(k, String(v));
      if (promotions) qs.set('promotions', '1');
      const a = document.createElement('a');
      a.href = `/api/admin/customers/export.csv?${qs}`;
      a.click();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={() => !busy && onClose()} title="Exportar clientes">
      <div className="space-y-4">
        <p className="-mt-2 text-sm text-stone-600">
          {tr(
            'Baixa uma planilha (CSV) com nome, telefone, e-mail, aniversário, saldo e última visita. Entram os clientes que aceitaram os Termos de Uso atuais.',
            'Descarrega uma folha de cálculo (CSV) com nome, telemóvel, e-mail, aniversário, saldo e última visita. Entram os clientes que aceitaram os Termos de Utilização atuais.',
          )}
        </p>
        <Field label="Quem exportar">
          <Select value={type} onChange={(e) => setType(e.target.value as Segment['type'])} disabled={busy}>
            <option value="all">Todos os clientes</option>
            <option value="birthdays">Aniversariantes do mês</option>
            <option value="inactive">Inativos</option>
          </Select>
        </Field>
        {type === 'birthdays' && (
          <Field label="Mês do aniversário">
            <Select value={month} onChange={(e) => setMonth(Number(e.target.value))} disabled={busy}>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m[0].toUpperCase() + m.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {type === 'inactive' && (
          <Field label="Sem visita há">
            <Select value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={busy}>
              {[30, 60, 90].map((d) => (
                <option key={d} value={d}>
                  Mais de {d} dias
                </option>
              ))}
            </Select>
          </Field>
        )}
        <StorePicker stores={stores} value={storeId} onChange={setStoreId} disabled={busy} />
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 px-3 py-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={promotions} onChange={(e) => setPromotions(e.target.checked)} disabled={busy} />
          <span>
            <span className="block font-medium">Só quem aceita promoções</span>
            <span className="block text-xs text-stone-500">
              Para usar a lista em ofertas. Sem marcar, a coluna &quot;Aceita promoções&quot; mostra quem aceitou.
            </span>
          </span>
        </label>
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={download} loading={busy}>
            {tr('Baixar CSV', 'Descarregar CSV')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
