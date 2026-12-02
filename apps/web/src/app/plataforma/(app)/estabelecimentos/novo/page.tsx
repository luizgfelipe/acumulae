'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { AddressForm } from '@/components/address-form';
import { CopyField } from '@/components/copy-field';
import { Alert, Button, Card, Field, FullPageSpinner, Input, LinkButton, Select, Switch } from '@/components/ui';
import { EMPTY_ADDRESS, addressPayload } from '@/lib/address';
import { ApiError, errorMessage, staffApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Plan, Segment, slugify } from '@/lib/platform';
import { useLoad } from '@/lib/use-load';

interface Created {
  tenantId: string;
  managerInviteUrl: string;
  managerInviteExpiresAt: string;
  storeSignupQrUrl: string;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export default function NewTenantPage() {
  const options = useLoad(
    async () => {
      const [plans, segments] = await Promise.all([staffApi<Plan[]>('/api/platform/plans'), staffApi<Segment[]>('/api/platform/segments')]);
      return { plans, segments };
    },
    [],
  );
  const [name, setName] = useState('');
  /** null = acompanha o nome; depois que a pessoa mexe, fica como ela deixou. */
  const [slug, setSlug] = useState<string | null>(null);
  const [plan, setPlan] = useState('PILOTO');
  const [expires, setExpires] = useState('');
  const [segment, setSegment] = useState('');
  const [listed, setListed] = useState(true);
  const [storeName, setStoreName] = useState('');
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [managerName, setManagerName] = useState('');
  const [managerEmail, setManagerEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  if (options.error) return <Alert>{options.error}</Alert>;
  if (!options.data) return <FullPageSpinner />;
  const { plans, segments } = options.data;
  const tenantSlug = slug ?? slugify(name);
  const groups = segments.reduce<Record<string, Segment[]>>((acc, s) => {
    (acc[s.group] ??= []).push(s);
    return acc;
  }, {});

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!SLUG.test(tenantSlug) || tenantSlug.length < 2) return setError('O endereço (slug) aceita só letras minúsculas, números e hífens, com pelo menos 2 caracteres.');
    const storeSlug = slugify(storeName);
    if (storeSlug.length < 2) return setError('Informe o nome da primeira unidade.');
    const parsed = addressPayload(address);
    if (!parsed.ok) return setError(parsed.error);
    setBusy(true);
    try {
      const res = await staffApi<Created>('/api/platform/tenants', {
        method: 'POST',
        body: {
          name,
          slug: tenantSlug,
          plan,
          ...(expires ? { planExpiresAt: expires } : {}),
          segment: segment || null,
          showInDirectory: listed,
          store: { name: storeName, slug: storeSlug, address: parsed.value },
          manager: { name: managerName, email: managerEmail },
        },
      });
      setCreated(res);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'TENANT_SLUG_EXISTS' ? 'Já existe um estabelecimento com este endereço (slug). Escolha outro.' : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <div className="max-w-2xl space-y-5">
        <h1 className="text-2xl font-bold">Estabelecimento criado</h1>
        <Card className="space-y-4">
          <Alert kind="success">
            {name} foi cadastrado e o convite seguiu para {managerEmail}.
          </Alert>
          <CopyField
            label="Link do convite do gestor"
            value={created.managerInviteUrl}
            hint={`Vale até ${formatDateTime(created.managerInviteExpiresAt)} e só pode ser usado uma vez. Envie também por outro canal, se preferir.`}
          />
          <CopyField label="Link do QR do balcão" value={created.storeSignupQrUrl} hint="É por ele que os clientes entram no programa. O gestor imprime o QR no painel." />
          <p className="text-sm text-stone-600">O programa de fidelidade é criado pelo gestor no painel, depois de aceitar o convite.</p>
          <div className="flex flex-wrap gap-2">
            <LinkButton href={`/plataforma/estabelecimentos/${created.tenantId}`}>Abrir o estabelecimento</LinkButton>
            <LinkButton href="/plataforma" variant="secondary">
              Voltar à lista
            </LinkButton>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <Link href="/plataforma" className="text-sm font-medium text-accent-600">
          ← Estabelecimentos
        </Link>
        <h1 className="mt-1 text-2xl font-bold">Novo estabelecimento</h1>
        <p className="text-stone-600">Cria o estabelecimento, a primeira unidade e o convite do gestor de uma vez.</p>
      </div>

      <form onSubmit={submit} className="space-y-5">
        <Card className="space-y-4">
          <h2 className="font-semibold">Estabelecimento</h2>
          <Field label="Nome">
            <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="Ex.: Café do Zé" />
          </Field>
          <Field label="Endereço no app (slug)" hint={`Os clientes entram por /e/${tenantSlug || 'nome-do-estabelecimento'}. Não dá para trocar depois.`}>
            <Input value={tenantSlug} onChange={(e) => setSlug(e.target.value.toLowerCase())} required maxLength={60} />
          </Field>
          <Field label="Segmento" hint="Usado no guia do app, por segmento e cidade.">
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
              <p className="text-xs text-stone-500">O gestor pode mudar isso depois, no perfil do painel.</p>
            </div>
            <Switch checked={listed} onChange={setListed} label="Aparecer no guia do app" />
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-semibold">Plano</h2>
          <Field label="Plano contratado">
            <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
              {plans.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} ({p.code})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Validade do plano" hint="Opcional. Em branco, o Piloto recebe a validade padrão dele e os demais ficam sem validade.">
            <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          </Field>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-semibold">Primeira unidade</h2>
          <Field label="Nome da unidade" hint="Aparece no app do cliente e no caixa.">
            <Input value={storeName} onChange={(e) => setStoreName(e.target.value)} required maxLength={120} placeholder="Ex.: Centro" />
          </Field>
          <AddressForm value={address} onChange={setAddress} lookupPath="/api/platform/cep" />
        </Card>

        <Card className="space-y-4">
          <h2 className="font-semibold">Gestor</h2>
          <p className="text-sm text-stone-600">Recebe por e-mail o convite para definir a senha e entrar no painel.</p>
          <Field label="Nome">
            <Input value={managerName} onChange={(e) => setManagerName(e.target.value)} required maxLength={120} />
          </Field>
          <Field label="E-mail">
            <Input type="email" value={managerEmail} onChange={(e) => setManagerEmail(e.target.value)} required maxLength={200} />
          </Field>
        </Card>

        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} size="lg">
          Criar estabelecimento
        </Button>
      </form>
    </div>
  );
}
