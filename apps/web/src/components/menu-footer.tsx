'use client';

import { ArrowRight, LogOut, LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { ReactNode } from 'react';
import { ThemePicker } from './theme-toggle';

/** Peças do rodapé do menu lateral (painel do estabelecimento e área da plataforma). */

const ROW = 'flex items-center gap-3 rounded-lg px-3 py-2.5 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900';

/** Atalho em destaque para outra área (ex.: abrir o caixa a partir do painel). */
export function MenuShortcut({ href, icon: Icon, children }: { href: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-xl border border-accent-600/20 bg-accent-100/60 px-3 py-2.5 font-semibold text-accent-700 transition duration-150 hover:border-accent-600/40 hover:bg-accent-100 motion-safe:active:scale-[0.98]"
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ArrowRight className="h-4 w-4 shrink-0 transition-transform duration-150 motion-safe:group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

/** Linha comum do rodapé: ícone + texto. Com `external`, vira um <a> (mailto etc.). */
export function MenuLink({
  href,
  icon: Icon,
  external,
  title,
  children,
}: {
  href: string;
  icon: LucideIcon;
  external?: boolean;
  title?: string;
  children: ReactNode;
}) {
  const content = (
    <>
      <Icon className="h-4.5 w-4.5 shrink-0 text-stone-500" aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>
    </>
  );
  return external ? (
    <a href={href} title={title} className={ROW}>
      {content}
    </a>
  ) : (
    <Link href={href} title={title} className={ROW}>
      {content}
    </Link>
  );
}

/** Seletor de tema, numa linha do menu. */
export function MenuTheme() {
  return (
    <div className="flex items-center justify-between gap-3 py-1 pr-1 pl-3 text-stone-600">
      <span>Tema</span>
      <ThemePicker compact />
    </div>
  );
}

/** Quem está logado e o botão de sair. */
export function MenuUser({ name, detail, onLogout }: { name: string; detail?: string; onLogout: () => void }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-stone-50 p-2">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 font-bold text-brand-800" aria-hidden>
        {name.trim()[0]?.toUpperCase()}
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate font-medium text-stone-800">{name}</p>
        {detail && <p className="truncate text-xs text-stone-500">{detail}</p>}
      </div>
      <button
        onClick={onLogout}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 font-medium text-stone-600 transition duration-150 hover:bg-red-50 hover:text-red-700 motion-safe:active:scale-[0.97]"
      >
        <LogOut className="h-4.5 w-4.5" aria-hidden />
        Sair
      </button>
    </div>
  );
}
