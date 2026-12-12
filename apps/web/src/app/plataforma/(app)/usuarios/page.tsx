'use client';

import { FormEvent, useState } from 'react';
import { CopyField } from '@/components/copy-field';
import { Alert, Badge, Button, Card, Field, FullPageSpinner, Input, Modal, Select } from '@/components/ui';
import { errorMessage, staffApi } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { PlatformRole, ROLE_LABELS, usePlatform } from '@/lib/platform';
import { useLoad } from '@/lib/use-load';

interface PlatformUser {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  status: 'ACTIVE' | 'INACTIVE';
  hasPassword: boolean;
  createdAt: string;
}

type Granted = PlatformUser & { created: boolean; setPasswordUrl?: string; setPasswordExpiresAt?: string };

const ROLE_HINT: Record<PlatformRole, string> = {
  ADMIN: 'Cadastra e edita estabelecimentos. Só consulta os planos.',
  DEVELOPER: 'Tudo do administrador, mais criar e editar planos, as telas técnicas e os usuários da plataforma.',
};

export default function PlatformUsersPage() {
  const me = usePlatform();
  const { data, error, reload } = useLoad(() => staffApi<PlatformUser[]>('/api/platform/users'), []);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<PlatformUser | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resent, setResent] = useState<Granted | null>(null);

  async function act(key: string, call: () => Promise<unknown>) {
    setBusy(key);
    setActionError(null);
    try {
      await call();
      await reload();
      return true;
    } catch (err) {
      setActionError(errorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const setRole = (u: PlatformUser, role: PlatformRole | null) =>
    act(u.id, () => staffApi(`/api/platform/users/${u.id}`, { method: 'PATCH', body: { role } }));

  /** Quem ainda não definiu a senha recebe um link novo (o anterior continua valendo até vencer). */
  const resend = (u: PlatformUser) =>
    act(u.id, async () => setResent(await staffApi<Granted>('/api/platform/users', { method: 'POST', body: { name: u.name, email: u.email, role: u.role } })));

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <FullPageSpinner />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Usuários da plataforma</h1>
          <p className="text-stone-600">Quem da equipe do Acumulaê entra nesta área e com qual perfil.</p>
        </div>
        <Button onClick={() => setAdding(true)}>Adicionar usuário</Button>
      </div>
      {actionError && <Alert>{actionError}</Alert>}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-stone-200 text-xs tracking-wide text-stone-500 uppercase">
            <tr>
              <th className="px-4 py-3 font-semibold">Pessoa</th>
              <th className="px-4 py-3 font-semibold">Perfil</th>
              <th className="px-4 py-3 font-semibold">Situação</th>
              <th className="px-4 py-3 font-semibold">Desde</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {data.map((u) => {
              const self = u.id === me.userId;
              return (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <span className="font-semibold">{u.name}</span> {self && <Badge>Você</Badge>}
                    <span className="block text-xs text-stone-500">{u.email}</span>
                  </td>
                  <td className="px-4 py-3">
                    {self ? (
                      <Badge color="brand">{ROLE_LABELS[u.role]}</Badge>
                    ) : (
                      <div className="w-44">
                      <Select
                        value={u.role}
                        onChange={(e) => setRole(u, e.target.value as PlatformRole)}
                        disabled={busy !== null}
                        aria-label={`Perfil de ${u.name}`}
                      >
                        <option value="ADMIN">{ROLE_LABELS.ADMIN}</option>
                        <option value="DEVELOPER">{ROLE_LABELS.DEVELOPER}</option>
                      </Select>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {u.status !== 'ACTIVE' ? <Badge color="red">Conta inativa</Badge> : u.hasPassword ? <Badge color="green">Ativo</Badge> : <Badge color="amber">Ainda não definiu a senha</Badge>}
                  </td>
                  <td className="px-4 py-3 text-stone-600">{formatDate(u.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {!u.hasPassword && (
                        <Button size="sm" variant="secondary" onClick={() => resend(u)} loading={busy === u.id}>
                          Novo link
                        </Button>
                      )}
                      {!self && (
                        <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setRemoving(u)} disabled={busy !== null}>
                          Tirar acesso
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-stone-500">
        Ninguém altera o próprio perfil: peça a outro desenvolvedor. Se todos perderem o acesso, a chave da plataforma (X-Platform-Key) cria um novo.
      </p>

      {adding && (
        <AddUser
          onClose={() => {
            setAdding(false);
            reload();
          }}
        />
      )}

      <Modal open={!!resent} onClose={() => setResent(null)} title="Novo link enviado">
        {resent?.setPasswordUrl && (
          <div className="space-y-4">
            <Alert kind="success">O link seguiu para {resent.email}.</Alert>
            <CopyField
              label="Link para definir a senha"
              value={resent.setPasswordUrl}
              hint={resent.setPasswordExpiresAt ? `Vale até ${formatDateTime(resent.setPasswordExpiresAt)} e só pode ser usado uma vez.` : undefined}
            />
            <Button onClick={() => setResent(null)} className="w-full">
              Fechar
            </Button>
          </div>
        )}
      </Modal>

      <Modal open={!!removing} onClose={() => setRemoving(null)} title={`Tirar o acesso de ${removing?.name ?? ''}?`}>
        <p className="text-sm text-stone-700">
          A pessoa deixa de entrar na área da plataforma na hora. A conta continua existindo, com os estabelecimentos em que ela trabalha, e o acesso pode ser
          devolvido depois.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRemoving(null)}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            loading={!!removing && busy === removing.id}
            onClick={async () => {
              if (removing) await setRole(removing, null);
              setRemoving(null);
            }}
          >
            Tirar acesso
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function AddUser({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<PlatformRole>('ADMIN');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Granted | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setDone(await staffApi<Granted>('/api/platform/users', { method: 'POST', body: { name, email, role } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={done ? 'Acesso concedido' : 'Adicionar usuário'}>
      {done ? (
        <div className="space-y-4">
          {done.setPasswordUrl ? (
            <>
              <Alert kind="success">
                {done.name} agora é {ROLE_LABELS[done.role]}. O link para definir a senha seguiu para {done.email}.
              </Alert>
              <CopyField
                label="Link para definir a senha"
                value={done.setPasswordUrl}
                hint={done.setPasswordExpiresAt ? `Vale até ${formatDateTime(done.setPasswordExpiresAt)} e só pode ser usado uma vez.` : undefined}
              />
            </>
          ) : (
            <Alert kind="success">
              {done.name} já tinha conta no painel e agora é {ROLE_LABELS[done.role]}. Entra com a mesma senha; nenhum e-mail foi enviado, então avise a
              pessoa.
            </Alert>
          )}
          <Button onClick={onClose} className="w-full">
            Fechar
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="E-mail" hint="Se já existir uma conta do painel com este e-mail, ela ganha o perfil e mantém a senha e o nome.">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
          </Field>
          <Field label="Nome">
            <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
          </Field>
          <Field label="Perfil" hint={ROLE_HINT[role]}>
            <Select value={role} onChange={(e) => setRole(e.target.value as PlatformRole)}>
              <option value="ADMIN">{ROLE_LABELS.ADMIN}</option>
              <option value="DEVELOPER">{ROLE_LABELS.DEVELOPER}</option>
            </Select>
          </Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={busy} className="w-full">
            Dar acesso
          </Button>
        </form>
      )}
    </Modal>
  );
}
