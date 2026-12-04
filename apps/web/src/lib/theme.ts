'use client';

import { useSyncExternalStore } from 'react';
import { DARK_QUERY, THEME_KEY } from './theme-script';

/** Escolha de quem usa: seguir o aparelho, sempre claro ou sempre escuro. */
export type ThemePref = 'system' | 'light' | 'dark';

/** Usado quando o navegador não deixa gravar (modo privado de alguns navegadores): vale até recarregar. */
let unsaved: ThemePref | null = null;
const listeners = new Set<() => void>();

function readPref(): ThemePref {
  if (unsaved) return unsaved;
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function isDark(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
    unsaved = null;
  } catch {
    unsaved = pref;
  }
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia(DARK_QUERY).matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // O script do <head> (theme-script.ts) já atualizou o data-theme nestes dois eventos (foi registrado antes); aqui só redesenha.
  const mq = window.matchMedia(DARK_QUERY);
  mq.addEventListener('change', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    mq.removeEventListener('change', onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** `pref` é a escolha gravada; `dark` é o tema que está na tela agora (no "automático", o do aparelho). */
export function useTheme() {
  const pref = useSyncExternalStore<ThemePref>(subscribe, readPref, () => 'system');
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  return { pref, dark, setPref: setThemePref };
}
