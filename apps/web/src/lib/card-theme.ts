import type { CSSProperties } from 'react';
import { tr } from './region';

/** Modelos de cartão que o estabelecimento escolhe no painel. */
export type CardStyle = 'CLASSICO' | 'DEGRADE' | 'MOLDURA' | 'LISTRAS' | 'PONTILHADO' | 'BRILHO' | 'NOITE' | 'SUAVE';

export interface BrandColors {
  primaryColor: string;
  /** null = a principal faz os dois papéis. */
  secondaryColor: string | null;
  cardStyle: CardStyle;
}

export interface CardStyleOption {
  value: CardStyle;
  label: string;
  hint: string;
  /** Modelo extra: só nos planos com `cardCustomization` (Profissional e acima). Os outros valem em todos. */
  extra: boolean;
}

/** Os básicos primeiro; a ordem é a das miniaturas no painel. */
export const CARD_STYLES: CardStyleOption[] = tr(
  [
    { value: 'CLASSICO', label: 'Clássico', hint: 'Topo na cor principal; selos e barra na secundária.', extra: false },
    { value: 'DEGRADE', label: 'Degradê', hint: 'Topo em degradê da principal para a secundária.', extra: false },
    { value: 'MOLDURA', label: 'Moldura', hint: 'Topo e selos na principal; borda na secundária.', extra: false },
    { value: 'LISTRAS', label: 'Listras', hint: 'Topo na principal com listras diagonais na secundária; selos e barra na secundária.', extra: true },
    { value: 'PONTILHADO', label: 'Pontilhado', hint: 'Topo na principal com bolinhas na secundária; borda na secundária.', extra: true },
    { value: 'BRILHO', label: 'Brilho', hint: 'Topo na principal com um brilho da secundária no canto.', extra: true },
    { value: 'NOITE', label: 'Noite', hint: 'Topo escuro com um brilho da secundária; selos e barra na principal.', extra: true },
    { value: 'SUAVE', label: 'Suave', hint: 'Topo claro, no tom da principal; selos e barra na secundária.', extra: true },
  ],
  [
    { value: 'CLASSICO', label: 'Clássico', hint: 'Topo na cor principal; carimbos e barra na secundária.', extra: false },
    { value: 'DEGRADE', label: 'Degradé', hint: 'Topo em degradé da principal para a secundária.', extra: false },
    { value: 'MOLDURA', label: 'Moldura', hint: 'Topo e carimbos na principal; contorno na secundária.', extra: false },
    { value: 'LISTRAS', label: 'Riscas', hint: 'Topo na principal com riscas diagonais na secundária; carimbos e barra na secundária.', extra: true },
    { value: 'PONTILHADO', label: 'Pontilhado', hint: 'Topo na principal com bolinhas na secundária; contorno na secundária.', extra: true },
    { value: 'BRILHO', label: 'Brilho', hint: 'Topo na principal com um brilho da secundária no canto.', extra: true },
    { value: 'NOITE', label: 'Noite', hint: 'Topo escuro com um brilho da secundária; carimbos e barra na principal.', extra: true },
    { value: 'SUAVE', label: 'Suave', hint: 'Topo claro, no tom da principal; carimbos e barra na secundária.', extra: true },
  ],
);

/** Quantos modelos valem em todos os planos. */
export const BASE_CARD_STYLES = CARD_STYLES.filter((o) => !o.extra).length;

const DARK = '#1c1917';
const LIGHT = '#ffffff';

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex: string): number {
  const [r, g, b] = channels(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste WCAG entre duas cores #RRGGBB (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/**
 * Texto branco ou escuro sobre as cores dadas (no degradê, a média das duas pontas).
 * Mesmo limiar do `readableOn`, para cores sólidas o resultado não muda em relação ao que já existia.
 */
function textOn(...bgs: string[]): string {
  const avg = bgs.reduce((sum, c) => sum + luminance(c), 0) / bgs.length;
  return avg > 0.45 ? DARK : LIGHT;
}

/** Mistura duas cores #RRGGBB: `t` = quanto de `b` entra (0 a 1). */
function mix(a: string, b: string, t: number): string {
  const [ca, cb] = [channels(a), channels(b)];
  return `#${ca.map((c, i) => Math.round(c + (cb[i] - c) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Cor #RRGGBB com transparência (`alpha` de 0 a 1), para desenhar por cima de outra. */
const fade = (hex: string, alpha: number) => `${hex}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`;

export interface CardTheme {
  /** Fundo do topo do cartão (cor sólida, degradê ou estampa) e a cor do texto sobre ele. */
  header: CSSProperties;
  /** Cor dos selos cheios, da barra de progresso e dos botões. */
  accent: string;
  /** Texto/ícone sobre `accent`. */
  accentFg: string;
  border: string;
  /** Fundo da inicial do estabelecimento no topo, quando não há logo (a letra é branca). */
  avatar: string;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
/** Brilho no canto de cima, à direita. A altura é fixa para o desenho ser o mesmo no topo baixo da lista e no alto do cartão aberto. */
const glow = (color: string) => `radial-gradient(ellipse 75% 150px at 100% 0%, ${color}, transparent)`;

export function cardTheme(b: Partial<BrandColors> & { primaryColor?: string | null }): CardTheme {
  const p = b.primaryColor && HEX.test(b.primaryColor) ? b.primaryColor : '#F26419';
  const hasSecondary = !!b.secondaryColor && HEX.test(b.secondaryColor);
  const s = hasSecondary ? b.secondaryColor! : p;
  const solid = (c: string): CSSProperties => ({ background: c, color: textOn(c) });
  const avatar = 'rgba(255,255,255,0.25)';
  // Estampa do topo: a secundária; sem ela, um tom mais claro (ou mais escuro) da própria principal.
  // Secundária que pede o texto da outra cor (escura sobre principal clara, ou o contrário) entra mais fraca, para não apagar o texto.
  const clash = textOn(s) !== textOn(p);
  const mark = (withSecondary: number, alone: number) => (hasSecondary ? fade(s, clash ? withSecondary / 2 : withSecondary) : fade(textOn(p), alone));
  switch (b.cardStyle) {
    case 'DEGRADE':
      return { header: { background: `linear-gradient(135deg, ${p}, ${s})`, color: textOn(p, s) }, accent: p, accentFg: textOn(p), border: p, avatar };
    case 'MOLDURA':
      return { header: solid(p), accent: p, accentFg: textOn(p), border: s, avatar };
    case 'LISTRAS':
      return {
        header: { background: `repeating-linear-gradient(135deg, ${mark(0.36, 0.14)} 0 8px, transparent 8px 16px), ${p}`, color: textOn(p) },
        accent: s,
        accentFg: textOn(s),
        border: p,
        avatar,
      };
    case 'PONTILHADO':
      return {
        header: { background: `radial-gradient(circle, ${mark(0.5, 0.2)} 1.5px, transparent 2px) 0 0 / 10px 10px, ${p}`, color: textOn(p) },
        accent: p,
        accentFg: textOn(p),
        border: s,
        avatar,
      };
    case 'BRILHO':
      return { header: { background: `${glow(mark(0.9, 0.3))}, ${p}`, color: textOn(p) }, accent: p, accentFg: textOn(p), border: p, avatar };
    case 'NOITE':
      // O texto é sempre branco: uma secundária clara entra mais fraca.
      return { header: { background: `${glow(fade(s, textOn(s) === LIGHT ? 0.65 : 0.4))}, ${DARK}`, color: LIGHT }, accent: p, accentFg: textOn(p), border: DARK, avatar };
    case 'SUAVE':
      // O tom do texto sai da própria principal, escurecida até ler bem sobre o topo claro.
      return { header: { background: mix(p, LIGHT, 0.86), color: mix(p, DARK, 0.72) }, accent: s, accentFg: textOn(s), border: p, avatar: p };
    default:
      return { header: solid(p), accent: s, accentFg: textOn(s), border: p, avatar };
  }
}
