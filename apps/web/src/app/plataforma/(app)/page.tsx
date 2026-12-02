'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Alert, Badge, Card, FullPageSpinner, Input, LinkButton, Select } from '@/components/ui';
import { staffApi } from '@/lib/api';
import { formatDate, plural } from '@/lib/format';
import { TenantRow } from '@/lib/platform';
import { useLoad } from '@/lib/use-load';

type StatusFilter = 'all' | 'ACTIVE' | 'SUSPENDED' | 'expired';

export default function TenantsPage() {
  const { data, error } = useLoad(() => staffApi<TenantRow[]>('/api/platform/tenants'), []);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter(
      (t) =>
        (!q || t.name.toLowerCase().includes(q) || t.slug.includes(q)) &&
        (status === 'all' || (status === 'expired' ? t.planExpired : t.status === status)),
    );
  }, [data, search, status]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <FullPageSpinner />;

  const suspended = data.filter((t) => t.status === 'SUSPENDED').length;
  const expired = data.filter((t) => t.planExpired).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Estabelecimentos</h1>
          <p className="text-stone-600">
            {plural(data.length, 'cadastrado', 'cadastrados')}
            {suspended > 0 && ` · ${plural(suspended, 'suspenso', 'suspensos')}`}
            {expired > 0 && ` · ${plural(expired, 'com plano vencido', 'com plano vencido')}`}
          </p>
        </div>
        <LinkButton href="/plataforma/estabelecimentos/novo">Novo estabelecimento</LinkButton>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="w-full max-w-xs">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome ou slug" aria-label="Buscar" />
        </div>
        <div>
        <Select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Situação">
          <option value="all">Todos</option>
          <option value="ACTIVE">Ativos</option>
          <option value="SUSPENDED">Suspensos</option>
          <option value="expired">Plano vencido</option>
        </Select>
        </div>
      </div>

      {rows.length === 0 ? (
        <Card>
          <p className="text-stone-600">{data.length === 0 ? 'Nenhum estabelecimento cadastrado ainda.' : 'Nenhum estabelecimento com esse filtro.'}</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-stone-200 text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-semibold">Estabelecimento</th>
                <th className="px-4 py-3 font-semibold">Situação</th>
                <th className="px-4 py-3 font-semibold">Plano</th>
                <th className="px-4 py-3 text-right font-semibold">Unidades</th>
                <th className="px-4 py-3 text-right font-semibold">Clientes</th>
                <th className="px-4 py-3 font-semibold">Cadastro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((t) => (
                <tr key={t.id} className="hover:bg-stone-50">
                  <td className="px-4 py-3">
                    <Link href={`/plataforma/estabelecimentos/${t.id}`} className="font-semibold text-accent-600 hover:underline">
                      {t.name}
                    </Link>
                    <span className="block text-xs text-stone-500">/e/{t.slug}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Badge color={t.status === 'ACTIVE' ? 'green' : 'red'}>{t.status === 'ACTIVE' ? 'Ativo' : 'Suspenso'}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    {t.plan}
                    <span className="block text-xs text-stone-500">
                      {t.planExpired ? (
                        <span className="font-semibold text-red-700">Venceu em {formatDate(t.planExpiresAt)}</span>
                      ) : t.planExpiresAt ? (
                        `Até ${formatDate(t.planExpiresAt)}`
                      ) : (
                        'Sem validade'
                      )}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{t.stores}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{t.customers}</td>
                  <td className="px-4 py-3 text-stone-600">{formatDate(t.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
