'use client';

import Link from 'next/link';
import { ReactNode, useEffect, useState } from 'react';
import { MONTHS } from '@/lib/announcements';
import { staffApi } from '@/lib/api';
import { formatShortDate } from '@/lib/format';
import { PointsInfo, pts } from '@/lib/points';
import { tr } from '@/lib/region';
import { useLoad } from '@/lib/use-load';
import { Alert, Badge, Button } from './ui';

/** Linhas por página (a paginação é feita no servidor). */
const PAGE_SIZE = 25;

interface BirthdayItem {
  customerId: string;
  membershipId: string;
  name: string;
  day: number;
  phone: string | null;
  marketingConsent: boolean;
  lastVisitAt: string | null;
}

interface InactiveItem {
  membershipId: string;
  name: string;
  phone: string | null;
  marketingConsent: boolean;
  programName: string;
  balance: number;
  goal: number;
  points: PointsInfo | null;
  rewardsAvailable: number;
  lastVisitAt: string;
}

const storeQuery = (storeId: string) => (storeId ? { storeId } : {});

/** Clientes que fazem aniversário no mês (e, com `storeId`, só os da unidade). */
export function BirthdaysList({ month, storeId }: { month: number; storeId: string }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [month, storeId]);
  const { data, error } = useLoad(
    () =>
      staffApi<{ total: number; pageSize: number; items: BirthdayItem[] }>('/api/admin/reports/birthdays', {
        query: { month, page, pageSize: PAGE_SIZE, ...storeQuery(storeId) },
      }),
    [month, page, storeId],
  );
  return (
    <ListBody error={error} loading={!data} empty={data?.items.length === 0} emptyText={`Nenhum cliente faz aniversário em ${MONTHS[month - 1]}.`}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-5 py-2.5">Dia</th>
              <th className="px-5 py-2.5">Cliente</th>
              <th className="px-5 py-2.5">{tr('Telefone', 'Telemóvel')}</th>
              <th className="hidden px-5 py-2.5 sm:table-cell">Última visita</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {data?.items.map((b) => (
              <tr key={b.customerId} className="transition-colors hover:bg-stone-50">
                <td className="px-5 py-3 font-semibold tabular-nums">{String(b.day).padStart(2, '0')}</td>
                <td className="px-5 py-3">
                  <Link href={`/painel/clientes/${b.membershipId}`} className="font-medium transition-colors hover:text-accent-600">
                    {b.name}
                  </Link>
                </td>
                <td className="px-5 py-3 tabular-nums">
                  {b.phone ?? '—'} {b.marketingConsent && <Badge color="green">aceita promoções</Badge>}
                </td>
                <td className="hidden px-5 py-3 text-stone-600 sm:table-cell">{b.lastVisitAt ? formatShortDate(b.lastVisitAt) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} total={data?.total ?? 0} pageSize={data?.pageSize ?? PAGE_SIZE} onPage={setPage} />
    </ListBody>
  );
}

/** Cartões sem visita há mais de `days` dias (e, com `storeId`, só os de clientes da unidade). */
export function InactiveList({ days, storeId }: { days: number; storeId: string }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [days, storeId]);
  const { data, error } = useLoad(
    () =>
      staffApi<{ total: number; pageSize: number; items: InactiveItem[] }>('/api/admin/reports/inactive', {
        query: { days, page, pageSize: PAGE_SIZE, ...storeQuery(storeId) },
      }),
    [days, page, storeId],
  );
  return (
    <ListBody error={error} loading={!data} empty={data?.items.length === 0} emptyText="Nenhum cliente inativo nesse período.">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-5 py-2.5">Cliente</th>
              <th className="hidden px-5 py-2.5 md:table-cell">Programa</th>
              <th className="px-5 py-2.5">Saldo</th>
              <th className="px-5 py-2.5">Última visita</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {data?.items.map((m) => (
              <tr key={m.membershipId} className="transition-colors hover:bg-stone-50">
                <td className="px-5 py-3">
                  <Link href={`/painel/clientes/${m.membershipId}`} className="font-medium transition-colors hover:text-accent-600">
                    {m.name}
                  </Link>
                  <p className="text-xs tabular-nums text-stone-500">
                    {m.phone ?? '—'} {m.marketingConsent && <Badge color="green">aceita promoções</Badge>}
                  </p>
                </td>
                <td className="hidden px-5 py-3 text-stone-600 md:table-cell">{m.programName}</td>
                <td className="px-5 py-3 tabular-nums">
                  {m.points ? pts(m.balance) : `${m.balance}/${m.goal}`} {m.rewardsAvailable > 0 && <Badge color="green">{m.rewardsAvailable} para usar</Badge>}
                </td>
                <td className="px-5 py-3 text-stone-600">{formatShortDate(m.lastVisitAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} total={data?.total ?? 0} pageSize={data?.pageSize ?? PAGE_SIZE} onPage={setPage} />
    </ListBody>
  );
}

/** Anterior / Próxima das listas paginadas no servidor. */
function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-stone-100 px-5 py-3 text-sm">
      <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Anterior
      </Button>
      <span className="text-stone-600">
        Página {page} de {pages}
      </span>
      <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {tr('Próxima', 'Seguinte')}
      </Button>
    </div>
  );
}

/** Erro, carregando ou vazio antes da tabela. */
export function ListBody({
  error,
  loading,
  empty,
  emptyText,
  children,
}: {
  error: string | null;
  loading: boolean;
  empty: boolean | undefined;
  emptyText: string;
  children: ReactNode;
}) {
  if (error)
    return (
      <div className="p-5">
        <Alert>{error}</Alert>
      </div>
    );
  if (loading) return <p className="p-5 text-sm text-stone-500">{tr('Carregando…', 'A carregar…')}</p>;
  if (empty) return <p className="p-5 text-sm text-stone-500">{emptyText}</p>;
  return <>{children}</>;
}
