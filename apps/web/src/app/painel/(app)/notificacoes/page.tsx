'use client';

import { Cake, Lock, UserX, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { BirthdaysList, InactiveList } from '@/components/audience-list';
import { usePanel } from '@/components/panel-context';
import { NotificationPreview, StorePicker } from '@/components/send-notification';
import { Alert, Button, Card, Field, FullPageSpinner, Input, Modal, Select, Textarea, cx } from '@/components/ui';
import { BODY_MAX, MONTHS, Segment, StoreOption, TITLE_MAX, audienceLabel, clients, notifications, segmentKeyOf, segmentQuery } from '@/lib/announcements';
import { errorMessage, newIdempotencyKey, staffApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { tr } from '@/lib/region';
import { useLoad } from '@/lib/use-load';

type Sent = { id: string; title: string; body: string; recipients: number; segment: string; store: StoreOption | null; createdAt: string; sentBy: string };

interface Overview {
  usage: { used: number; max: number | null };
  /** Unidades ativas (a escolha da unidade aparece com 2 ou mais). */
  stores: StoreOption[];
  /** Histórico paginado no servidor (mais recentes primeiro). */
  total: number;
  page: number;
  pageSize: number;
  items: Sent[];
}

interface Preview {
  /** Clientes no público escolhido. */
  total: number;
  /** Desses, quantos aceitaram promoções (quem recebe). */
  audience: number;
  usage: { used: number; max: number | null };
}

type AudienceType = Segment['type'];

const HISTORY_PAGE = 20;

/** Públicos do envio. Aniversariantes e inativos pedem o plano com relatórios. */
const AUDIENCES: Array<{ type: AudienceType; label: string; hint: string; icon: LucideIcon; needsReports?: boolean }> = [
  { type: 'all', label: 'Todos', hint: 'Quem aceitou promoções', icon: Users },
  { type: 'birthdays', label: 'Aniversariantes', hint: tr('Do mês que você escolher', 'Do mês que escolher'), icon: Cake, needsReports: true },
  { type: 'inactive', label: 'Inativos', hint: 'Sem visita há 30, 60 ou 90 dias', icon: UserX, needsReports: true },
];

/** Texto sugerido para cada público; "Todos" começa em branco. */
const SUGGESTIONS: Record<AudienceType, { title: string; body: string }> = {
  all: { title: '', body: '' },
  birthdays: {
    title: 'Feliz aniversário! 🎉',
    body: tr('Neste mês do seu aniversário, venha comemorar com a gente.', 'Neste mês do seu aniversário, venha celebrar connosco.'),
  },
  inactive: {
    title: tr('Estamos com saudade!', 'Temos saudades suas!'),
    body: tr(
      'Faz tempo que você não aparece. Passe aqui e continue juntando selos no seu cartão.',
      'Já há algum tempo que não nos visita. Passe por cá e continue a juntar carimbos no seu cartão.',
    ),
  },
};

/** O texto ainda é uma sugestão (ou está vazio): trocar de público pode substituí-lo sem apagar nada do gestor. */
const isSuggestion = (title: string, body: string) => Object.values(SUGGESTIONS).some((s) => s.title === title && s.body === body);

/**
 * Notificações: o gestor escolhe para quem (todos, aniversariantes do mês ou inativos, e a unidade), escreve a
 * mensagem e envia. Chega no sino do app (e no celular) de quem aceitou promoções. Abaixo, os clientes do
 * público escolhido e o histórico de envios.
 */
export default function AnnouncementsPage() {
  const { me, plan, reload: reloadPanel } = usePanel();
  const { data, error, reload } = useLoad(() => staffApi<Overview>('/api/admin/announcements', { query: { pageSize: HISTORY_PAGE } }), []);
  /** Páginas seguintes do histórico, carregadas no "Ver mais". */
  const [older, setOlder] = useState<{ page: number; items: Sent[] }>({ page: 1, items: [] });
  const [loadingMore, setLoadingMore] = useState(false);

  const [type, setType] = useState<AudienceType>('all');
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [days, setDays] = useState(30);
  /** Unidade escolhida ("" = todas). */
  const [storeId, setStoreId] = useState('');
  /** O gestor tocou num público que o plano não tem: mostra o convite para o Profissional. */
  const [lockedHint, setLockedHint] = useState(false);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const segment: Segment = type === 'birthdays' ? { type, month } : type === 'inactive' ? { type, days } : { type: 'all' };
  const segmentKey = segmentKeyOf(segment);

  /** Quantos estão no público e quantos recebem (null enquanto conta). */
  const [preview, setPreview] = useState<Preview | null>(null);
  /** Muda a cada envio, para recontar o uso do mês. */
  const [sentCount, setSentCount] = useState(0);
  useEffect(() => {
    let stale = false;
    setPreview(null);
    const s: Segment = type === 'birthdays' ? { type, month } : type === 'inactive' ? { type, days } : { type: 'all' };
    staffApi<Preview>('/api/admin/announcements/preview', { query: segmentQuery(s, storeId) })
      .then((r) => !stale && setPreview(r))
      .catch((err) => !stale && setMsg({ kind: 'error', text: errorMessage(err) }));
    return () => {
      stale = true;
    };
  }, [type, month, days, storeId, sentCount]);

  /** Chave do envio: a mesma enquanto o conteúdo não muda, então tentar de novo depois de uma falha de rede não envia duas vezes. */
  const sendKey = useRef(newIdempotencyKey());
  /** Um envio por vez, mesmo com dois cliques antes de o botão desabilitar. */
  const inFlight = useRef(false);
  useEffect(() => {
    sendKey.current = newIdempotencyKey();
  }, [title, body, segmentKey, storeId]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <FullPageSpinner />;

  const ctx = me.context!;
  const hasFilters = !!plan?.features.reports;
  const { used, max } = preview?.usage ?? data.usage;
  const left = max === null ? null : Math.max(0, max - used);
  const blocked = left === 0;
  const valid = title.trim().length >= 3 && body.trim().length >= 3;
  const store = data.stores.find((s) => s.id === storeId) ?? null;
  const audience = preview?.audience ?? null;
  const label = audienceLabel(segmentKey, store);

  const history = [...data.items, ...older.items];
  const hasMore = history.length < data.total;

  function pickAudience(next: (typeof AUDIENCES)[number]) {
    if (next.needsReports && !hasFilters) {
      setLockedHint(true);
      return;
    }
    setLockedHint(false);
    setMsg(null);
    setType(next.type);
    // Troca a sugestão junto com o público, sem mexer no que o gestor já escreveu.
    if (isSuggestion(title, body)) {
      setTitle(SUGGESTIONS[next.type].title);
      setBody(SUGGESTIONS[next.type].body);
    }
  }

  async function loadMore() {
    setLoadingMore(true);
    try {
      const next = older.page + 1;
      const r = await staffApi<Overview>('/api/admin/announcements', { query: { page: next, pageSize: HISTORY_PAGE } });
      setOlder((cur) => ({ page: next, items: [...cur.items, ...r.items] }));
    } catch (err) {
      setMsg({ kind: 'error', text: errorMessage(err) });
    } finally {
      setLoadingMore(false);
    }
  }

  function ask(e: FormEvent) {
    e.preventDefault();
    if (!valid || blocked || !audience) return;
    setMsg(null);
    setConfirmOpen(true);
  }

  async function send() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    try {
      const r = await staffApi<{ recipients: number }>('/api/admin/announcements', {
        method: 'POST',
        headers: { 'Idempotency-Key': sendKey.current },
        body: { title: title.trim(), body: body.trim(), segment, storeId: store?.id ?? null },
      });
      setTitle(SUGGESTIONS[type].title);
      setBody(SUGGESTIONS[type].body);
      setMsg({ kind: 'success', text: `Notificação enviada para ${clients(r.recipients)}.` });
      setOlder({ page: 1, items: [] });
      setSentCount((n) => n + 1);
      reload();
      reloadPanel();
    } catch (err) {
      setMsg({ kind: 'error', text: errorMessage(err) });
    } finally {
      inFlight.current = false;
      setSending(false);
      setConfirmOpen(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold">Notificações aos clientes</h1>
          <p className="mt-1 text-stone-600">
            {tr(
              <>Escolha para quem, escreva a mensagem e envie. Ela aparece no sino do app (e no celular, para quem ativou) de quem aceitou receber promoções do {ctx.tenantName}.</>,
              <>Escolha para quem, escreva a mensagem e envie. Aparece no sino da app (e no telemóvel, para quem a ativou) de quem aceitou receber promoções do {ctx.tenantName}.</>,
            )}
          </p>
        </div>
        <p className="rounded-xl bg-surface px-4 py-2 text-sm shadow-sm ring-1 ring-stone-200">
          <span className="text-stone-500">Neste mês: </span>
          <span className="font-bold tabular-nums">
            {used}
            {max !== null && ` de ${max}`}
          </span>
          <span className="block text-xs text-stone-500">{max === null ? 'Sem limite no seu plano' : max === 0 ? tr('Não incluídas no seu plano', 'Não incluídas no seu plano') : tr('O limite renova no dia 1º', 'O limite é renovado no dia 1')}</span>
        </p>
      </div>

      <form onSubmit={ask} className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {/* 1. Para quem */}
          <Card>
            <StepTitle n={1}>Para quem</StepTitle>
            <div role="radiogroup" aria-label="Para quem" className="grid gap-2 sm:grid-cols-3">
              {AUDIENCES.map((a) => {
                const locked = !!a.needsReports && !hasFilters;
                const selected = type === a.type;
                return (
                  <button
                    key={a.type}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => pickAudience(a)}
                    disabled={sending}
                    className={cx(
                      'relative flex items-start gap-3 rounded-xl border p-3 text-left transition duration-150',
                      selected ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-stone-200 bg-surface hover:border-stone-300 hover:bg-stone-50',
                      locked && 'opacity-70',
                    )}
                  >
                    <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-lg', selected ? 'bg-brand-600 text-white' : 'bg-stone-100 text-stone-600')}>
                      <a.icon className="h-4.5 w-4.5" aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-stone-900">{a.label}</span>
                      <span className="block text-xs text-stone-500">{a.hint}</span>
                    </span>
                    {locked && <Lock className="absolute top-2 right-2 h-3.5 w-3.5 text-stone-400" aria-label="Bloqueado no seu plano" />}
                  </button>
                );
              })}
            </div>

            {lockedHint && (
              <div className="mt-3">
                <Alert kind="info">
                  Enviar só para aniversariantes ou inativos está disponível a partir do plano Profissional.{' '}
                  <Link href="/painel/plano" className="font-semibold underline">
                    {tr('Ver meu plano', 'Ver o meu plano')}
                  </Link>
                </Alert>
              </div>
            )}

            {(type !== 'all' || data.stores.length >= 2) && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {type === 'birthdays' && (
                  <Field label="Mês do aniversário">
                    <Select value={month} onChange={(e) => setMonth(Number(e.target.value))} disabled={sending}>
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
                    <Select value={days} onChange={(e) => setDays(Number(e.target.value))} disabled={sending}>
                      {[30, 60, 90].map((d) => (
                        <option key={d} value={d}>
                          Mais de {d} dias
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <StorePicker stores={data.stores} value={storeId} onChange={setStoreId} disabled={sending} />
              </div>
            )}

            <div className="mt-4 rounded-xl bg-stone-50 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</p>
              {preview ? (
                <>
                  <p className="mt-0.5 text-2xl font-extrabold tabular-nums">
                    {clients(preview.audience)} <span className="text-base font-semibold text-stone-500">{preview.audience === 1 ? 'recebe' : 'recebem'}</span>
                  </p>
                  {type !== 'all' && preview.audience !== preview.total && (
                    <p className="text-sm text-stone-600">
                      De {clients(preview.total)} no filtro, só quem aceitou receber promoções.
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-0.5 text-sm text-stone-500">{tr('Contando os clientes…', 'A contar os clientes…')}</p>
              )}
            </div>
          </Card>

          {/* 2. Mensagem */}
          <Card>
            <StepTitle n={2}>Mensagem</StepTitle>
            <div className="space-y-4">
              <Field label="Título" hint={`${title.length}/${TITLE_MAX}`}>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={TITLE_MAX} placeholder={tr('Ex.: Rodízio em dobro nesta terça', 'Ex.: Carimbos a dobrar nesta terça-feira')} required />
              </Field>
              <Field label="Mensagem" hint={`${body.length}/${BODY_MAX}`}>
                <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={BODY_MAX} rows={5} required placeholder="Conte a novidade em poucas linhas." />
              </Field>
            </div>
          </Card>
        </div>

        {/* 3. Conferir e enviar */}
        <div className="lg:col-span-2">
          <div className="space-y-4 lg:sticky lg:top-8">
            <Card>
              <StepTitle n={3}>Conferir e enviar</StepTitle>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Como o cliente vê</p>
              <NotificationPreview title={title} body={body} />
              <div className="mt-4 space-y-3">
                {blocked && (
                  <Alert kind="warning">
                    {max === 0
                      ? tr('Seu plano não inclui notificações aos clientes.', 'O seu plano não inclui notificações aos clientes.')
                      : tr(`Você já usou as ${max} notificações do mês no seu plano.`, `Já usou as ${max} notificações do mês no seu plano.`)}{' '}
                    <Link href="/painel/plano" className="font-semibold underline">
                      {tr('Ver meu plano', 'Ver o meu plano')}
                    </Link>
                  </Alert>
                )}
                {!blocked && audience === 0 && (
                  <Alert kind="info">
                    {type !== 'all'
                      ? tr(
                          'Ninguém neste filtro aceitou receber promoções, então não há para quem enviar.',
                          'Ninguém neste filtro aceitou receber promoções, por isso não há a quem enviar.',
                        )
                      : store
                        ? `Nenhum cliente da unidade ${store.name} aceitou receber promoções ainda.`
                        : tr(
                            `Ainda nenhum cliente aceitou receber promoções. O app pergunta isso a cada cliente no cartão do ${ctx.tenantName}.`,
                            `Ainda nenhum cliente aceitou receber promoções. A app pergunta isso a cada cliente no cartão do ${ctx.tenantName}.`,
                          )}
                  </Alert>
                )}
                {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
                <Button type="submit" className="w-full" disabled={!valid || blocked || !audience}>
                  {audience ? `Enviar para ${clients(audience)}` : 'Enviar notificação'}
                </Button>
                {left !== null && !blocked && <p className="text-center text-xs text-stone-500">Gasta 1 das {notifications(left)} que restam no mês.</p>}
              </div>
            </Card>
          </div>
        </div>
      </form>

      {/* Clientes do público escolhido */}
      {type === 'all' ? (
        <p className="px-1 text-sm text-stone-600">
          Para ver quem são os clientes e quem aceita promoções, abra{' '}
          <Link href="/painel/clientes" className="font-medium text-accent-600 underline">
            Clientes
          </Link>
          .
        </p>
      ) : (
        <Card className="p-0">
          <div className="border-b border-stone-100 p-5">
            <h2 className="font-semibold">{label}</h2>
            <p className="text-sm text-stone-600">
              {preview ? `${clients(preview.total)} no filtro. ` : ''}
              {tr('Telefone completo só de quem aceitou receber promoções.', 'Telemóvel completo só de quem aceitou receber promoções.')}
            </p>
          </div>
          {type === 'birthdays' ? <BirthdaysList month={month} storeId={storeId} /> : <InactiveList days={days} storeId={storeId} />}
        </Card>
      )}

      <Card className="p-0">
        <h2 className="px-5 pt-5 pb-3 font-semibold">
          Enviadas {data.total > 0 && <span className="font-normal text-stone-500">({data.total})</span>}
        </h2>
        {history.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-stone-500">Nenhuma notificação enviada ainda.</p>
        ) : (
          <ul className="divide-y divide-stone-100 border-t border-stone-100">
            {history.map((a) => (
              <li key={a.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-xs text-stone-500">
                    {formatDateTime(a.createdAt)} · {a.sentBy} · {clients(a.recipients)}
                  </p>
                </div>
                <p className="mt-0.5 text-sm whitespace-pre-line text-stone-600">{a.body}</p>
                <p className="mt-1 text-xs text-stone-500">Para: {audienceLabel(a.segment, a.store)}</p>
              </li>
            ))}
          </ul>
        )}
        {hasMore && (
          <div className="border-t border-stone-100 p-4">
            <Button variant="secondary" className="w-full" loading={loadingMore} onClick={loadMore}>
              Ver mais antigas
            </Button>
          </div>
        )}
      </Card>

      <Modal open={confirmOpen} onClose={() => !sending && setConfirmOpen(false)} title="Enviar notificação?">
        <div className="space-y-4">
          <p className="text-stone-700">
            A notificação &quot;{title.trim()}&quot; vai para {clients(audience ?? 0)} ({label}).{' '}
            {tr('Depois de enviada, não dá para desfazer.', 'Depois de enviada, não é possível anular.')}
            {left !== null && ` ${left - 1 === 1 ? 'Fica' : 'Ficam'} ${notifications(left - 1)} neste mês.`}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setConfirmOpen(false)} disabled={sending}>
              Voltar
            </Button>
            <Button className="flex-1" loading={sending} onClick={send}>
              Enviar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function StepTitle({ n, children }: { n: number; children: string }) {
  return (
    <h2 className="mb-4 flex items-center gap-2.5 font-semibold">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">{n}</span>
      {children}
    </h2>
  );
}
