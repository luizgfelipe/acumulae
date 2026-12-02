'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { Alert, Button, Field, Input, Logo } from '@/components/ui';
import { errorMessage, staffApi } from '@/lib/api';
import { tr } from '@/lib/region';
import { StaffArea, StaffMe } from '@/lib/staff';

const TITLES = { caixa: 'Caixa', painel: 'Painel do estabelecimento', plataforma: 'Área da plataforma' };

/** Login de atendentes, gestores e equipe da plataforma (/caixa/entrar, /painel/entrar e /plataforma/entrar). */
export function StaffLogin({ area }: { area: StaffArea | 'plataforma' }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next')?.startsWith(`/${area}`) ? params.get('next')! : `/${area}`;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const me = await staffApi<StaffMe>('/api/staff/auth/login', { method: 'POST', body: { email, password } });
      if (area === 'plataforma') {
        if (me.user.platformRole) return router.replace(next);
        setError('Seu acesso não inclui a área da plataforma.');
        setLoading(false);
        return;
      }
      // Quem só administra a plataforma entra por qualquer tela de login e cai na área dela.
      if (!me.workplaces.length && me.user.platformRole) return router.replace('/plataforma');
      if (!me.workplaces.length) {
        setError(tr('Seu acesso não está ativo em nenhum estabelecimento.', 'O seu acesso não está ativo em nenhum estabelecimento.'));
        setLoading(false);
        return;
      }
      const needsChoice = !me.context || (area === 'caixa' && !me.context.storeId);
      router.replace(needsChoice ? `/caixa/unidade?next=${encodeURIComponent(next)}` : next);
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-stone-100 px-5">
      <div className="w-full max-w-sm rounded-3xl bg-white p-7 shadow-sm">
        <Logo />
        <h1 className="mt-6 text-xl font-bold">{TITLES[area]}</h1>
        <p className="mb-6 text-sm text-stone-600">
          {area === 'plataforma'
            ? tr('Acesso da equipe do Acumulaê. Entre com seu e-mail e senha.', 'Acesso da equipa do Acumulaê. Entre com o seu e-mail e palavra-passe.')
            : tr('Entre com o e-mail e a senha do seu convite.', 'Entre com o e-mail e a palavra-passe do seu convite.')}
        </p>
        <form onSubmit={submit} className="space-y-4">
          <Field label="E-mail">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
          </Field>
          <Field label={tr('Senha', 'Palavra-passe')}>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={loading} size="lg" className="w-full">
            Entrar
          </Button>
        </form>
        <div className="mt-5 flex justify-between text-sm">
          <Link href="/painel/esqueci-senha" className="font-medium text-accent-600">
            {tr('Esqueci a senha', 'Esqueci-me da palavra-passe')}
          </Link>
          <Link href={area === 'painel' ? '/caixa/entrar' : '/painel/entrar'} className="text-stone-500">
            {area === 'painel' ? 'Ir para o caixa' : 'Ir para o painel'}
          </Link>
        </div>
      </div>
    </div>
  );
}
