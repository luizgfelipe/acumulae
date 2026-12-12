'use client';

import { FormEvent, useState } from 'react';
import { MoneyInput } from '@/components/money-input';
import { Alert, Badge, Button, Card, Field, FullPageSpinner, Input, Modal, Select } from '@/components/ui';
import { errorMessage, staffApi } from '@/lib/api';
import { formatMoney, plural } from '@/lib/format';
import { SUPPORT_LABELS } from '@/lib/plan';
import { Plan, SupportChannel, usePlatform } from '@/lib/platform';
import { useLoad } from '@/lib/use-load';

const CODE = /^[A-Z0-9_]{2,40}$/;

const FEATURES: Array<[keyof Pick<Plan, 'cardCustomization' | 'customStampImage' | 'reports' | 'customerExport' | 'networkDashboard'>, string]> = [
  ['cardCustomization', 'Modelos extras do cartão (além dos 3 básicos)'],
  ['customStampImage', 'Imagem própria no selo'],
  ['reports', 'Notificação por filtro e relatório por funcionário'],
  ['customerExport', 'Exportar clientes'],
  ['networkDashboard', 'Painel da rede'],
];

const limit = (n: number | null) => (n === null ? 'Ilimitado' : String(n));

export default function PlansPage() {
  const { data, error, reload } = useLoad(() => staffApi<Plan[]>('/api/platform/plans'), []);
  /** Plano em edição; 'new' = criando. */
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  /** Criar e editar plano é só do DEVELOPER (a API também recusa); o ADMIN só consulta. */
  const canEdit = usePlatform().role === 'DEVELOPER';

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <FullPageSpinner />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Planos</h1>
          <p className="text-stone-600">Limites e recursos de cada plano de contratação.</p>
        </div>
        {canEdit && <Button onClick={() => setEditing('new')}>Novo plano</Button>}
      </div>

      {canEdit ? (
        <Alert kind="info">
          Alterar um plano vale na hora para todos os estabelecimentos que estão nele. Reduzir um limite não desativa o que já existe: só impede criar
          ou ativar além dele.
        </Alert>
      ) : (
        <Alert kind="info">Somente consulta: criar e editar planos é só para o perfil Desenvolvedor.</Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {data.map((p) => (
          <Card key={p.code}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate font-semibold">{p.name}</h2>
                <p className="text-xs text-stone-500">{p.code}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {!p.listed && <Badge>Fora da comparação</Badge>}
                <Badge color={p.tenants > 0 ? 'brand' : 'stone'}>{plural(p.tenants, 'estabelecimento', 'estabelecimentos')}</Badge>
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold">
              {formatMoney(p.priceCents)}
              <span className="text-sm font-normal text-stone-500"> por mês</span>
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              <Row label="Programas ativos" value={limit(p.maxActivePrograms)} />
              <Row label="Funcionários" value={limit(p.maxStaff)} />
              <Row label="Unidades inclusas" value={String(p.includedStores)} />
              <Row label="Unidade extra" value={p.extraStorePriceCents === null ? 'Não vende' : formatMoney(p.extraStorePriceCents)} />
              <Row label="Avisos por mês, por unidade" value={p.announcementsPerStore === 0 ? 'Não inclui' : limit(p.announcementsPerStore)} />
              <Row label="Ícones de selo" value={String(p.maxStampIcons)} />
              <Row label="Suporte" value={SUPPORT_LABELS[p.supportChannel]} />
            </dl>
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {FEATURES.map(([key, label]) => (
                <li key={key}>
                  <Badge color={p[key] ? 'green' : 'stone'}>
                    {p[key] ? '✓' : '✕'} {label}
                  </Badge>
                </li>
              ))}
            </ul>
            {canEdit && (
              <div className="mt-4">
                <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>
                  Editar
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>

      {canEdit && editing && (
        <PlanForm
          key={editing === 'new' ? 'new' : editing.code}
          plan={editing === 'new' ? null : editing}
          existing={data.map((p) => p.code)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-stone-500">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </>
  );
}

/** Limite numérico com a opção "ilimitado" (null). */
function LimitField({
  label,
  hint,
  value,
  onChange,
  max,
  min = 1,
}: {
  label: string;
  hint?: string;
  value: string | null;
  onChange: (v: string | null) => void;
  max: number;
  /** 0 só onde o plano pode não ter o recurso (avisos). */
  min?: number;
}) {
  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium text-stone-700">{label}</span>
      <div className="flex items-center gap-3">
        <Input
          type="number"
          min={min}
          max={max}
          step={1}
          value={value ?? ''}
          disabled={value === null}
          onChange={(e) => onChange(e.target.value)}
          required={value !== null}
          aria-label={label}
          className="disabled:bg-stone-100"
        />
        <label className="flex shrink-0 items-center gap-2 text-sm text-stone-700">
          <input type="checkbox" className="h-4 w-4" checked={value === null} onChange={(e) => onChange(e.target.checked ? null : '1')} />
          Ilimitado
        </label>
      </div>
      {hint && <span className="block text-xs text-stone-500">{hint}</span>}
    </div>
  );
}

const text = (n: number | null) => (n === null ? null : String(n));

function PlanForm({ plan, existing, onClose, onSaved }: { plan: Plan | null; existing: string[]; onClose: () => void; onSaved: () => void }) {
  const [code, setCode] = useState(plan?.code ?? '');
  const [name, setName] = useState(plan?.name ?? '');
  const [priceCents, setPriceCents] = useState<number | null>(plan?.priceCents ?? 0);
  const [maxActivePrograms, setMaxActivePrograms] = useState(text(plan ? plan.maxActivePrograms : 1));
  const [maxStaff, setMaxStaff] = useState(text(plan ? plan.maxStaff : 2));
  const [announcements, setAnnouncements] = useState(text(plan ? plan.announcementsPerStore : 4));
  const [includedStores, setIncludedStores] = useState(String(plan?.includedStores ?? 1));
  const [sellsExtra, setSellsExtra] = useState(plan ? plan.extraStorePriceCents !== null : false);
  const [extraCents, setExtraCents] = useState<number | null>(plan?.extraStorePriceCents ?? null);
  const [maxStampIcons, setMaxStampIcons] = useState(String(plan?.maxStampIcons ?? 5));
  const [features, setFeatures] = useState({
    cardCustomization: plan?.cardCustomization ?? false,
    customStampImage: plan?.customStampImage ?? false,
    reports: plan?.reports ?? false,
    customerExport: plan?.customerExport ?? false,
    networkDashboard: plan?.networkDashboard ?? false,
  });
  const [supportChannel, setSupportChannel] = useState<SupportChannel>(plan?.supportChannel ?? 'EMAIL');
  const [listed, setListed] = useState(plan?.listed ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!plan) {
      if (!CODE.test(code)) return setError('O código usa de 2 a 40 letras maiúsculas, números ou _.');
      if (existing.includes(code)) return setError('Já existe um plano com este código. Edite o plano na lista.');
    }
    const int = (v: string | null) => (v === null ? null : Number(v));
    setBusy(true);
    try {
      await staffApi(`/api/platform/plans/${plan?.code ?? code}`, {
        method: 'PUT',
        body: {
          name: name.trim(),
          priceCents: priceCents ?? 0,
          maxActivePrograms: int(maxActivePrograms),
          maxStaff: int(maxStaff),
          announcementsPerStore: int(announcements),
          includedStores: Number(includedStores),
          extraStorePriceCents: sellsExtra ? (extraCents ?? 0) : null,
          maxStampIcons: Number(maxStampIcons),
          ...features,
          supportChannel,
          listed,
        },
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={plan ? `Editar ${plan.name}` : 'Novo plano'}>
      <form onSubmit={submit} className="space-y-4">
        {plan ? (
          plan.tenants > 0 && (
            <Alert kind="warning">
              {plural(plan.tenants, 'estabelecimento usa', 'estabelecimentos usam')} este plano: a mudança vale para {plan.tenants === 1 ? 'ele' : 'todos'} na hora.
            </Alert>
          )
        ) : (
          <Field label="Código" hint="Letras maiúsculas, números e _. Não dá para trocar depois.">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required maxLength={40} placeholder="EX.: PREMIUM" />
          </Field>
        )}
        <Field label="Nome">
          <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        </Field>
        <Field label="Preço por mês" hint="Informativo: a cobrança não passa pelo sistema.">
          <MoneyInput cents={priceCents} onCents={setPriceCents} />
        </Field>
        <LimitField label="Programas ativos ao mesmo tempo" value={maxActivePrograms} onChange={setMaxActivePrograms} max={50} />
        <LimitField label="Funcionários" hint="Gestores e atendentes ativos, mais os convites pendentes." value={maxStaff} onChange={setMaxStaff} max={10000} />
        <LimitField
          label="Avisos por mês, por unidade"
          hint="0 = o plano não envia avisos aos clientes."
          value={announcements}
          onChange={setAnnouncements}
          max={10000}
          min={0}
        />
        <Field label="Unidades inclusas">
          <Input type="number" min={1} max={1000} step={1} value={includedStores} onChange={(e) => setIncludedStores(e.target.value)} required />
        </Field>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
            <input type="checkbox" className="h-4 w-4" checked={sellsExtra} onChange={(e) => setSellsExtra(e.target.checked)} />
            Vende unidade extra
          </label>
          {sellsExtra && (
            <Field label="Preço de cada unidade extra, por mês">
              <MoneyInput cents={extraCents} onCents={setExtraCents} />
            </Field>
          )}
        </div>
        <Field label="Ícones de selo liberados" hint="Os primeiros do catálogo, de 1 a 15.">
          <Input type="number" min={1} max={15} step={1} value={maxStampIcons} onChange={(e) => setMaxStampIcons(e.target.value)} required />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-stone-700">Recursos</legend>
          {FEATURES.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={features[key]} onChange={(e) => setFeatures({ ...features, [key]: e.target.checked })} />
              {label}
            </label>
          ))}
        </fieldset>
        <Field label="Canal de suporte">
          <Select value={supportChannel} onChange={(e) => setSupportChannel(e.target.value as SupportChannel)}>
            {(Object.keys(SUPPORT_LABELS) as SupportChannel[]).map((c) => (
              <option key={c} value={c}>
                {SUPPORT_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={listed} onChange={(e) => setListed(e.target.checked)} />
          <span>
            Aparece na comparação de planos do painel
            <span className="block text-xs text-stone-500">Desmarcado, só quem está no plano o vê em &quot;Meu plano&quot;.</span>
          </span>
        </label>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} className="w-full">
          {plan ? 'Salvar plano' : 'Criar plano'}
        </Button>
      </form>
    </Modal>
  );
}
