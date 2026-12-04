'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useState } from 'react';
import { Alert, Badge, Button, Card, FullPageSpinner, Select } from '@/components/ui';
import { staffApi } from '@/lib/api';
import { LOCALE, TZ } from '@/lib/region';
import { useLoad } from '@/lib/use-load';

interface AuditRow {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  payloadSummary: unknown;
  statusCode: number | null;
  sourceIp: string | null;
  createdAt: string;
  /** null = chamada feita com a chave da plataforma. */
  actor: { id: string; name: string; email: string } | null;
}

interface AuditPage {
  total: number;
  page: number;
  pageSize: number;
  items: AuditRow[];
}

const PAGE_SIZE = 50;

const when = (iso: string) =>
  new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(iso));

export default function Page() {
  return (
    <Suspense>
      <AuditLog />
    </Suspense>
  );
}

function AuditLog() {
  const targetId = useSearchParams().get('targetId') ?? '';
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(
    () => staffApi<AuditPage>('/api/platform/audit', { query: { page, pageSize: PAGE_SIZE, targetId, failed: failed ? 'true' : undefined } }),
    [page, targetId, failed],
  );

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <FullPageSpinner />;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Auditoria</h1>
          <p className="text-stone-600">
            O que foi feito na plataforma, por quem e de onde. Com a chave, toda chamada é registrada; pela área da plataforma, só o que altera algo e as
            tentativas recusadas.
          </p>
        </div>
        <Button variant="secondary" onClick={reload} loading={loading}>
          Atualizar
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div>
        <Select
          value={failed ? 'failed' : 'all'}
          onChange={(e) => {
            setFailed(e.target.value === 'failed');
            setPage(1);
          }}
          aria-label="Filtro"
        >
          <option value="all">Todas as chamadas</option>
          <option value="failed">Só recusadas e com erro</option>
        </Select>
        </div>
        {targetId && (
          <span className="flex items-center gap-2 text-sm text-stone-600">
            Só o alvo <span className="font-mono text-xs">{targetId}</span>
            <Link href="/plataforma/auditoria" className="font-medium text-accent-600 underline">
              ver tudo
            </Link>
          </span>
        )}
        <span className="text-sm text-stone-500">{data.total} registros</span>
      </div>

      {data.items.length === 0 ? (
        <Card>
          <p className="text-stone-600">Nenhum registro com esse filtro.</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-stone-200 text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-semibold">Quando</th>
                <th className="px-4 py-3 font-semibold">Quem</th>
                <th className="px-4 py-3 font-semibold">Ação</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">IP</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.items.map((r) => {
                const hasDetails = r.payloadSummary !== null || !!r.targetId;
                return (
                  <Fragment key={r.id}>
                    <tr className="align-top">
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">{when(r.createdAt)}</td>
                      <td className="px-4 py-3">
                        {r.actor ? (
                          <>
                            {r.actor.name}
                            <span className="block text-xs text-stone-500">{r.actor.email}</span>
                          </>
                        ) : (
                          <span className="text-stone-500">Chave da plataforma</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs break-all">{r.action}</td>
                      <td className="px-4 py-3">
                        <Badge color={r.statusCode === null ? 'stone' : r.statusCode >= 400 ? 'red' : 'green'}>{r.statusCode ?? '—'}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{r.sourceIp ?? '—'}</td>
                      <td className="px-4 py-3 text-right">
                        {hasDetails && (
                          <button onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id} className="text-sm font-medium text-accent-600">
                            {open === r.id ? 'Fechar' : 'Detalhes'}
                          </button>
                        )}
                      </td>
                    </tr>
                    {open === r.id && (
                      <tr className="bg-stone-50">
                        <td colSpan={6} className="space-y-2 px-4 py-3 text-xs">
                          {r.targetId && (
                            <p>
                              Alvo ({r.targetType === 'user' ? 'usuário' : 'estabelecimento'}):{' '}
                              {r.targetType === 'tenant' ? (
                                <Link href={`/plataforma/estabelecimentos/${r.targetId}`} className="font-mono text-accent-600 underline">
                                  {r.targetId}
                                </Link>
                              ) : (
                                <span className="font-mono">{r.targetId}</span>
                              )}
                            </p>
                          )}
                          {r.payloadSummary !== null && (
                            <pre className="max-h-64 overflow-auto rounded-lg bg-surface p-3 font-mono whitespace-pre-wrap text-stone-700">
                              {JSON.stringify(r.payloadSummary, null, 2)}
                            </pre>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <Button variant="secondary" size="sm" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
            ← Mais recentes
          </Button>
          <span className="text-stone-600">
            Página {page} de {pages}
          </span>
          <Button variant="secondary" size="sm" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>
            Mais antigos →
          </Button>
        </div>
      )}
    </div>
  );
}
