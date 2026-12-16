'use client';

import { useState } from 'react';
import { staffApi } from '@/lib/api';
import { TZ, tr } from '@/lib/region';
import { useLoad } from '@/lib/use-load';
import { ListBody } from './audience-list';
import { Badge, Card, Field, Input, cx } from './ui';

interface StaffItem {
  staffUserId: string;
  name: string;
  credits: number;
  stamps: number;
  phoneCredits: number;
  phoneShare: number;
  reversedCredits: number;
  redemptions: number;
  phoneRedemptions: number;
  attention: boolean;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const isoDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);

/** Lançamentos por funcionário no período: uso do telefone, estornos e resgates (aba de Funcionários). */
export function StaffReport() {
  const today = isoDay(new Date());
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const { data, error } = useLoad(() => staffApi<{ teamPhoneShare: number; items: StaffItem[] }>('/api/admin/reports/staff', { query: { from, to } }), [from, to]);
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-100 p-5">
        <div className="max-w-md">
          <h2 className="font-semibold">{tr('Lançamentos por funcionário', 'Registos por funcionário')}</h2>
          <p className="text-sm text-stone-600">
            {tr(
              `Lançar pelo telefone dispensa o QR do cliente. Um uso muito acima da média da equipe (${data ? pct(data.teamPhoneShare) : '…'}) vale uma conferida.`,
              `Registar pelo telemóvel dispensa o QR do cliente. Um uso muito acima da média da equipa (${data ? pct(data.teamPhoneShare) : '…'}) merece ser verificado.`,
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Field label="De">
            <Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          </Field>
          <Field label="Até">
            <Input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} />
          </Field>
        </div>
      </div>
      <ListBody error={error} loading={!data} empty={data?.items.length === 0} emptyText={tr('Nenhum lançamento no período.', 'Nenhum registo no período.')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="px-5 py-2.5">Funcionário</th>
                <th className="px-5 py-2.5 text-right">{tr('Lançamentos', 'Registos')}</th>
                <th className="px-5 py-2.5 text-right">{tr('Selos ou pontos', 'Carimbos ou pontos')}</th>
                <th className="px-5 py-2.5 text-right">{tr('Pelo telefone', 'Pelo telemóvel')}</th>
                <th className="px-5 py-2.5 text-right">{tr('Estornados', 'Anulados')}</th>
                <th className="px-5 py-2.5 text-right">Resgates</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data?.items.map((s) => (
                <tr key={s.staffUserId} className={cx('transition-colors hover:bg-stone-50', s.attention && 'bg-amber-50/60')}>
                  <td className="px-5 py-3 font-medium">
                    {s.name} {s.attention && <Badge color="amber">{tr('conferir', 'verificar')}</Badge>}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">{s.credits}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{s.stamps}</td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {s.phoneCredits} <span className="text-stone-500">({pct(s.phoneShare)})</span>
                  </td>
                  <td className={cx('px-5 py-3 text-right tabular-nums', s.reversedCredits > 0 && 'text-red-700')}>{s.reversedCredits}</td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {s.redemptions}
                    {s.phoneRedemptions > 0 && <span className="text-stone-500">{tr(` (${s.phoneRedemptions} pelo telefone)`, ` (${s.phoneRedemptions} pelo telemóvel)`)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListBody>
    </Card>
  );
}
