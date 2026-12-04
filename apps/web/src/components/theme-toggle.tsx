'use client';

import { Moon, Sun, SunMoon } from 'lucide-react';
import { ThemePref, useTheme } from '@/lib/theme';
import { cx } from './ui';

const OPTIONS: Array<{ value: ThemePref; label: string; Icon: typeof Sun }> = [
  { value: 'system', label: 'Automático', Icon: SunMoon },
  { value: 'light', label: 'Claro', Icon: Sun },
  { value: 'dark', label: 'Escuro', Icon: Moon },
];

/**
 * Escolha do tema: automático (segue o aparelho), claro ou escuro.
 * `compact` mostra só os ícones, para caber no rodapé do menu.
 */
export function ThemePicker({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { pref, setPref } = useTheme();
  return (
    <div role="radiogroup" aria-label="Tema" className={cx('rounded-xl bg-stone-100 p-1', compact ? 'inline-flex' : 'flex', className)}>
      {OPTIONS.map(({ value, label, Icon }) => {
        const on = pref === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={compact ? label : undefined}
            title={compact ? label : undefined}
            onClick={() => setPref(value)}
            className={cx(
              'flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition duration-150 motion-safe:active:scale-[0.97]',
              compact ? 'h-8 w-9' : 'h-10 flex-1 px-2',
              on ? 'bg-surface text-stone-900 shadow-sm dark:bg-stone-300' : 'text-stone-500 hover:text-stone-900',
            )}
          >
            <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden />
            {!compact && label}
          </button>
        );
      })}
    </div>
  );
}

/** Botão só com o ícone, que alterna entre claro e escuro (cabeçalho do caixa, onde não cabe o seletor). */
export function ThemeButton({ className }: { className?: string }) {
  const { dark, setPref } = useTheme();
  const label = dark ? 'Usar tema claro' : 'Usar tema escuro';
  return (
    <button type="button" onClick={() => setPref(dark ? 'light' : 'dark')} aria-label={label} title={label} className={className}>
      {dark ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
    </button>
  );
}
