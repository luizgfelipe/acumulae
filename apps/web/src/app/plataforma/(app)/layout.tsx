'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { Alert, Badge, FullPageSpinner, Logo, cx } from '@/components/ui';
import { PlatformContext, PlatformMe, ROLE_LABELS, usePlatformMe } from '@/lib/platform';
import { staffLogout } from '@/lib/staff';

const NAV = [
  { href: '/plataforma', label: 'Estabelecimentos' },
  { href: '/plataforma/planos', label: 'Planos' },
];

/** Telas técnicas: só o DEVELOPER vê (a API também recusa para os demais). */
const TECH_NAV = [
  { href: '/plataforma/push', label: 'Fila de notificações' },
  { href: '/plataforma/reconciliacao', label: 'Reconciliação de saldos' },
  { href: '/plataforma/auditoria', label: 'Auditoria' },
  { href: '/plataforma/usuarios', label: 'Usuários da plataforma' },
];

export default function PlatformLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { me, error } = usePlatformMe();
  const [menuOpen, setMenuOpen] = useState(false);

  // Fecha o menu mobile ao navegar.
  useEffect(() => setMenuOpen(false), [pathname]);

  // Trava a rolagem da página com o menu aberto.
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  if (error) return <div className="p-6"><Alert>{error}</Alert></div>;
  if (!me) return <FullPageSpinner />;

  const brand = (
    <div className="flex items-center gap-2">
      <Logo />
      <Badge color="brand">Plataforma</Badge>
    </div>
  );

  return (
    <PlatformContext.Provider value={me}>
      <div className="min-h-dvh bg-canvas md:flex">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-stone-200 bg-surface px-4 py-3 md:hidden">
          {brand}
          <button
            onClick={() => setMenuOpen(true)}
            className="grid h-10 w-10 place-items-center rounded-xl text-stone-700 transition-colors hover:bg-stone-100"
            aria-label="Abrir menu"
            aria-expanded={menuOpen}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </header>

        {menuOpen && (
          <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
            <div className="absolute inset-0 bg-black/40" onClick={() => setMenuOpen(false)} />
            <div className="absolute inset-y-0 right-0 flex w-72 max-w-[85%] flex-col bg-surface shadow-xl">
              <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
                {brand}
                <button
                  onClick={() => setMenuOpen(false)}
                  className="grid h-10 w-10 place-items-center rounded-xl text-2xl leading-none text-stone-600 transition-colors hover:bg-stone-100"
                  aria-label="Fechar menu"
                >
                  ×
                </button>
              </div>
              <SideMenu pathname={pathname} me={me} />
            </div>
          </div>
        )}

        <aside className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col md:border-r md:border-stone-200 md:bg-surface">
          <div className="px-4 py-4">{brand}</div>
          <SideMenu pathname={pathname} me={me} />
        </aside>

        <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
      </div>
    </PlatformContext.Provider>
  );
}

function SideMenu({ pathname, me }: { pathname: string; me: PlatformMe }) {
  const router = useRouter();
  const isActive = (href: string) =>
    href === '/plataforma' ? pathname === '/plataforma' || pathname.startsWith('/plataforma/estabelecimentos') : pathname.startsWith(href);

  const item = (n: { href: string; label: string }) => (
    <Link
      key={n.href}
      href={n.href}
      aria-current={isActive(n.href) ? 'page' : undefined}
      className={cx(
        'relative rounded-lg px-3 py-2.5 text-sm font-medium transition duration-150',
        isActive(n.href)
          ? 'bg-brand-50 text-brand-700 before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-brand-600'
          : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 motion-safe:hover:translate-x-0.5',
      )}
    >
      {n.label}
    </Link>
  );

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <nav className="flex flex-col gap-1 px-3 py-2">
        {NAV.map(item)}
        {me.role === 'DEVELOPER' && (
          <>
            <p className="mt-4 mb-1 px-3 text-xs font-semibold tracking-wide text-stone-400 uppercase">Técnico</p>
            {TECH_NAV.map(item)}
          </>
        )}
      </nav>
      <div className="mt-auto space-y-1 border-t border-stone-100 px-3 py-3 text-sm">
        <p className="px-3 py-1 text-xs text-stone-500">
          {me.name ?? 'Acesso por chave'} · {ROLE_LABELS[me.role]}
        </p>
        {me.hasWorkplaces && (
          <Link href="/painel" className="block rounded-lg px-3 py-2.5 text-stone-600 transition-colors hover:bg-stone-100">
            Painel do estabelecimento
          </Link>
        )}
        <button
          onClick={async () => {
            await staffLogout();
            router.replace('/plataforma/entrar');
          }}
          className="block w-full rounded-lg px-3 py-2.5 text-left text-stone-600 transition-colors hover:bg-stone-100"
        >
          Sair
        </button>
      </div>
    </div>
  );
}
