'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { AddressForm } from '@/components/address-form';
import { CopyField } from '@/components/copy-field';
import { Alert, Badge, Button, Card, Field, FullPageSpinner, Input, Modal, Select, Switch, TenantAvatar } from '@/components/ui';
import { EMPTY_ADDRESS, addressPayload } from '@/lib/address';
import { ApiError, errorMessage, staffApi } from '@/lib/api';
import { formatDate, formatDateTime, plural } from '@/lib/format';
import { Plan, Segment, TenantDetail, dateInputValue, slugify, usePlatform } from '@/lib/platform';
import { pointsRule } from '@/lib/points';
import { TZ } from '@/lib/region';
import { useLoad } from '@/lib/use-load';

type Msg = { kind: 'success' | 'error'; text: string } | null;

export default function TenantPage() {
  const { id } = useParams<{ id: string }>();
  const me = usePlatform();
  const { data, error, setData } = useLoad(
    async () => {
      const [tenant, plans, segments] = await Promise.all([
        staffApi<TenantDetail>(`/api/platform/tenants/${id}`),
        staffApi<Plan[]>('/api/platform/plans'),
        staffApi<Segment[]>('/api/platform/segments'),
      ]);
      return { tenant, plans, segments };
    },
    [id],
  );
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <FullPageSpinner />;
  const { tenant: t, plans, segments } = data;
  const setTenant = (tenant: TenantDetail) => setData({ ...data, tenant });
  const reloadTenant = async () => setTenant(await staffApi<TenantDetail>(`/api/platform/tenants/${id}`));
  const active = t.status === 'ACTIVE';

  async function toggleStatus() {
    setStatusBusy(true);
    setStatusError(null);
    try {
      await staffApi(`/api/platform/tenants/${id}/${active ? 'suspend' : 'reactivate'}`, { method: 'POST' });
      await reloadTenant();
      setConfirmStatus(false);
    } catch (err) {
      setStatusError(errorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <Link href="/plataforma" className="text-sm font-medium text-accent-600">
          ← Estabelecimentos
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <TenantAvatar name={t.name} logoUrl={t.branding?.logoUrl} color={t.branding?.primaryColor} size={48} />
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold">{t.name}</h1>
              <p className="text-sm text-stone-600">
                /e/{t.slug} · cadastrado em {formatDate(t.createdAt)} · {plural(t.customers, 'cliente', 'clientes')}
              </p>
            </div>
            <Badge color={active ? 'green' : 'red'}>{active ? 'Ativo' : 'Suspenso'}</Badge>
          </div>
          <Button variant={active ? 'danger' : 'success'} onClick={() => setConfirmStatus(true)}>
            {active ? 'Suspender' : 'Reativar'}
          </Button>
        </div>
      </div>

      {!active && (
        <Alert kind="warning">Suspenso: o caixa e o painel estão bloqueados e ninguém novo entra no programa. Os clientes continuam vendo o cartão.</Alert>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <DataCard key={`data-${t.name}-${t.segment}-${t.showInDirectory}`} tenant={t} segments={segments} onSaved={setTenant} />
        <PlanCard key={`plan-${t.plan}-${t.planExpiresAt}-${t.extraStores}`} tenant={t} plans={plans} onSaved={setTenant} />
        <StoresCard tenant={t} onChanged={reloadTenant} />
        <TeamCard tenant={t} onChanged={reloadTenant} />

        <Card>
          <h2 className="mb-3 font-semibold">Programas de fidelidade</h2>
          {t.programs.length === 0 ? (
            <p className="text-sm text-stone-600">Nenhum programa ainda. O gestor cria o primeiro no painel; até lá o caixa não lança.</p>
          ) : (
            <ul className="divide-y divide-stone-100 text-sm">
              {t.programs.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.name ?? 'Programa de fidelidade'}</span>
                    <span className="block truncate text-xs text-stone-500">
                      {p.kind === 'PONTOS' && p.pointValueCents ? pointsRule(p.pointValueCents, p.minRedeemPoints) : `${p.goal} ${p.unitLabel} → ${p.rewardDescription}`}
                    </span>
                  </span>
                  <Badge color={p.active ? 'green' : 'stone'}>{p.active ? 'Ativo' : 'Inativo'}</Badge>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-stone-500">Os programas são criados e editados pelo gestor, no painel do estabelecimento.</p>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-semibold">Links</h2>
          <CopyField label="Link do QR do balcão" value={t.storeSignupQrUrl} hint="É por ele que os clientes entram no programa." />
          {me.role === 'DEVELOPER' && (
            <Link href={`/plataforma/auditoria?targetId=${t.id}`} className="inline-block text-sm font-medium text-accent-600 underline">
              Ver a auditoria deste estabelecimento
            </Link>
          )}
        </Card>
      </div>

      <Modal open={confirmStatus} onClose={() => setConfirmStatus(false)} title={active ? `Suspender ${t.name}?` : `Reativar ${t.name}?`}>
        <p className="text-sm text-stone-700">
          {active
            ? 'O caixa e o painel ficam bloqueados na hora e ninguém novo entra no programa. Nada é apagado: os clientes continuam vendo o cartão, e você pode reativar quando quiser.'
            : 'O caixa e o painel voltam a funcionar na hora, com tudo como estava.'}
        </p>
        {statusError && (
          <div className="mt-3">
            <Alert>{statusError}</Alert>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmStatus(false)}>
            Cancelar
          </Button>
          <Button variant={active ? 'danger' : 'success'} onClick={toggleStatus} loading={statusBusy}>
            {active ? 'Suspender' : 'Reativar'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

// ───────────── Dados ─────────────

function DataCard({ tenant, segments, onSaved }: { tenant: TenantDetail; segments: Segment[]; onSaved: (t: TenantDetail) => void }) {
  const [name, setName] = useState(tenant.name);
  const [segment, setSegment] = useState(tenant.segment ?? '');
  const [listed, setListed] = useState(tenant.showInDirectory);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const dirty = name.trim() !== tenant.name || segment !== (tenant.segment ?? '') || listed !== tenant.showInDirectory;
  const groups = segments.reduce<Record<string, Segment[]>>((acc, s) => {
    (acc[s.group] ??= []).push(s);
    return acc;
  }, {});

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      onSaved(
        await staffApi<TenantDetail>(`/api/platform/tenants/${tenant.id}`, {
          method: 'PATCH',
          body: { name: name.trim(), segment: segment || null, showInDirectory: listed },
        }),
      );
    } catch (err) {
      setMsg({ kind: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="mb-4 font-semibold">Dados</h2>
      <form onSubmit={save} className="space-y-4">
        <Field label="Nome" hint="O gestor não troca o nome pelo painel: só por aqui.">
          <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </Field>
        <Field label="Segmento">
          <Select value={segment} onChange={(e) => setSegment(e.target.value)}>
            <option value="">Não informado</option>
            {Object.entries(groups).map(([group, items]) => (
              <optgroup key={group} label={group}>
                {items.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <div className="flex items-start justify-between gap-4 rounded-xl border border-stone-200 p-3">
          <div>
            <p className="text-sm font-medium text-stone-800">Aparecer no guia do app</p>
            <p className="text-xs text-stone-500">O gestor também controla isso no perfil do painel.</p>
          </div>
          <Switch checked={listed} onChange={setListed} label="Aparecer no guia do app" />
        </div>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <Button type="submit" loading={busy} disabled={!dirty}>
          Salvar
        </Button>
      </form>
    </Card>
  );
}

// ───────────── Plano ─────────────

function PlanCard({ tenant, plans, onSaved }: { tenant: TenantDetail; plans: Plan[]; onSaved: (t: TenantDetail) => void }) {
  const savedExpires = dateInputValue(tenant.planExpiresAt, TZ);
  const [plan, setPlan] = useState(tenant.plan);
  const [expires, setExpires] = useState(savedExpires);
  const [extra, setExtra] = useState(String(tenant.extraStores));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const extraNumber = Number(extra);
  const validExtra = extra.trim() !== '' && Number.isInteger(extraNumber) && extraNumber >= 0 && extraNumber <= 200;
  const dirty = plan !== tenant.plan || expires !== savedExpires || (validExtra && extraNumber !== tenant.extraStores);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!validExtra) return setMsg({ kind: 'error', text: 'Unidades extras: informe um número de 0 a 200.' });
    setBusy(true);
    setMsg(null);
    try {
      onSaved(
        await staffApi<TenantDetail>(`/api/platform/tenants/${tenant.id}`, {
          method: 'PATCH',
          body: {
            ...(plan !== tenant.plan ? { plan } : {}),
            // Só vai quando a data mudou: sem ela, a troca de plano segue a regra padrão da validade.
            ...(expires !== savedExpires ? { planExpiresAt: expires || null } : {}),
            ...(extraNumber !== tenant.extraStores ? { extraStores: extraNumber } : {}),
          },
        }),
      );
    } catch (err) {
      setMsg({ kind: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="mb-1 font-semibold">Plano</h2>
      <p className="mb-4 text-sm text-stone-600">
        {tenant.planExpired ? (
          <>
            <strong className="text-red-700">Plano vencido em {formatDate(tenant.planExpiresAt)}.</strong> Hoje valem os limites do {tenant.effectivePlan}.
          </>
        ) : (
          <>
            Vale o plano {tenant.effectivePlan}
            {tenant.planExpiresAt ? ` até ${formatDate(tenant.planExpiresAt)}` : ', sem validade'}.
          </>
        )}{' '}
        {tenant.maxStores === null ? 'Unidades ilimitadas.' : `Até ${plural(tenant.maxStores, 'unidade ativa', 'unidades ativas')}.`}
      </p>
      <form onSubmit={save} className="space-y-4">
        <Field label="Plano contratado">
          <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name} ({p.code})
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Validade"
          hint="Vale até o fim do dia escolhido. Em branco = sem validade. Ao trocar de plano sem mexer na data, entrar no Piloto ganha a validade padrão dele e sair do Piloto remove a validade."
        >
          <div className="flex gap-2">
            <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
            {expires && (
              <Button type="button" variant="secondary" onClick={() => setExpires('')} className="shrink-0">
                Sem validade
              </Button>
            )}
          </div>
        </Field>
        <Field label="Unidades extras contratadas" hint="Somam às unidades inclusas no plano. Não valem com o plano vencido.">
          <Input type="number" min={0} max={200} step={1} value={extra} onChange={(e) => setExtra(e.target.value)} />
        </Field>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <Button type="submit" loading={busy} disabled={!dirty}>
          Salvar plano
        </Button>
      </form>
    </Card>
  );
}

// ───────────── Unidades ─────────────

function StoresCard({ tenant, onChanged }: { tenant: TenantDetail; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const slug = slugify(name);
    if (slug.length < 2) return setError('Informe o nome da unidade.');
    const parsed = addressPayload(address);
    if (!parsed.ok) return setError(parsed.error);
    setBusy(true);
    try {
      await staffApi(`/api/platform/tenants/${tenant.id}/stores`, { method: 'POST', body: { name, slug, address: parsed.value } });
      await onChanged();
      setName('');
      setAddress(EMPTY_ADDRESS);
      setOpen(false);
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'STORE_SLUG_EXISTS' ? 'Já existe uma unidade com este nome neste estabelecimento.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold">Unidades ({tenant.stores.length})</h2>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          Adicionar unidade
        </Button>
      </div>
      <ul className="divide-y divide-stone-100 text-sm">
        {tenant.stores.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block truncate font-medium">{s.name}</span>
              <span className="block truncate text-xs text-stone-500">{s.address ?? 'Sem endereço'}</span>
            </span>
            <Badge color={s.status === 'ACTIVE' ? 'green' : 'stone'}>{s.status === 'ACTIVE' ? 'Ativa' : 'Inativa'}</Badge>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-stone-500">
        Por aqui a unidade é criada mesmo acima do limite do plano. Editar e desativar unidades é feito pelo gestor, no painel.
      </p>

      <Modal open={open} onClose={() => setOpen(false)} title="Adicionar unidade">
        <form onSubmit={add} className="space-y-4">
          <Field label="Nome da unidade" hint="Aparece no app do cliente e no caixa.">
            <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          </Field>
          <AddressForm value={address} onChange={setAddress} lookupPath="/api/platform/cep" />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={busy} className="w-full">
            Adicionar
          </Button>
        </form>
      </Modal>
    </Card>
  );
}

// ───────────── Equipe e convites ─────────────

const ROLE = { MANAGER: 'Gestor', ATTENDANT: 'Atendente' };

function TeamCard({ tenant, onChanged }: { tenant: TenantDetail; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'MANAGER' | 'ATTENDANT'>('MANAGER');
  const [storeIds, setStoreIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string; inviteUrl: string; expiresAt: string } | null>(null);
  const activeStores = tenant.stores.filter((s) => s.status === 'ACTIVE');

  function close() {
    setOpen(false);
    setSent(null);
    setError(null);
    setEmail('');
    setName('');
    setRole('MANAGER');
    setStoreIds([]);
  }

  async function invite(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (role === 'ATTENDANT' && storeIds.length === 0) return setError('Escolha em quais unidades o atendente trabalha.');
    setBusy(true);
    try {
      const r = await staffApi<{ inviteUrl: string; expiresAt: string }>(`/api/platform/tenants/${tenant.id}/invites`, {
        method: 'POST',
        body: { email, name: name.trim() || null, role, ...(role === 'ATTENDANT' ? { storeIds } : {}) },
      });
      setSent({ email, ...r });
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold">Equipe ({tenant.staff.length})</h2>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          Convidar
        </Button>
      </div>
      {tenant.staff.length === 0 ? (
        <p className="text-sm text-stone-600">Ninguém aceitou o convite ainda.</p>
      ) : (
        <ul className="divide-y divide-stone-100 text-sm">
          {tenant.staff.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{s.name}</span>
                <span className="block truncate text-xs text-stone-500">{s.email}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {s.status !== 'ACTIVE' && <Badge>Inativo</Badge>}
                <Badge color={s.role === 'MANAGER' ? 'brand' : 'stone'}>{ROLE[s.role]}</Badge>
              </span>
            </li>
          ))}
        </ul>
      )}
      {tenant.pendingInvites.length > 0 && (
        <>
          <h3 className="mt-4 mb-1 text-sm font-semibold text-stone-700">Convites pendentes</h3>
          <ul className="divide-y divide-stone-100 text-sm">
            {tenant.pendingInvites.map((i) => (
              <li key={`${i.email}-${i.expiresAt}`} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate">{i.email}</span>
                  <span className="block text-xs text-stone-500">Vale até {formatDateTime(i.expiresAt)}</span>
                </span>
                <Badge color="amber">{ROLE[i.role]}</Badge>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3 text-xs text-stone-500">Para reenviar um convite que venceu ou se perdeu, convide o mesmo e-mail de novo.</p>

      <Modal open={open} onClose={close} title={sent ? 'Convite enviado' : 'Convidar para a equipe'}>
        {sent ? (
          <div className="space-y-4">
            <Alert kind="success">O convite seguiu para {sent.email}.</Alert>
            <CopyField label="Link do convite" value={sent.inviteUrl} hint={`Vale até ${formatDateTime(sent.expiresAt)} e só pode ser usado uma vez.`} />
            <Button onClick={close} className="w-full">
              Fechar
            </Button>
          </div>
        ) : (
          <form onSubmit={invite} className="space-y-4">
            <Field label="E-mail">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
            </Field>
            <Field label="Nome" hint="Opcional: a pessoa confirma o nome ao aceitar.">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </Field>
            <Field label="Perfil">
              <Select value={role} onChange={(e) => setRole(e.target.value as 'MANAGER' | 'ATTENDANT')}>
                <option value="MANAGER">Gestor (painel e todas as unidades)</option>
                <option value="ATTENDANT">Atendente (caixa das unidades escolhidas)</option>
              </Select>
            </Field>
            {role === 'ATTENDANT' && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-stone-700">Unidades</legend>
                {activeStores.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={storeIds.includes(s.id)}
                      onChange={(e) => setStoreIds(e.target.checked ? [...storeIds, s.id] : storeIds.filter((x) => x !== s.id))}
                    />
                    {s.name}
                  </label>
                ))}
              </fieldset>
            )}
            {error && <Alert>{error}</Alert>}
            <Button type="submit" loading={busy} className="w-full">
              Enviar convite
            </Button>
          </form>
        )}
      </Modal>
    </Card>
  );
}
