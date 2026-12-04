'use client';

import Link from 'next/link';
import { Check, ChevronDown } from 'lucide-react';
import {
  ButtonHTMLAttributes,
  CSSProperties,
  ChangeEvent,
  Children,
  Fragment,
  InputHTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { tr } from '@/lib/region';

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark' | 'success';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white shadow-sm hover:bg-brand-strong hover:shadow-md hover:shadow-brand-600/30 disabled:bg-brand-200',
  secondary: 'bg-surface text-stone-800 border border-stone-300 hover:border-stone-400 hover:bg-stone-50 disabled:text-stone-400',
  ghost: 'bg-transparent text-stone-700 hover:bg-stone-100 hover:text-stone-900',
  danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700 dark:hover:bg-red-500 hover:shadow-md hover:shadow-red-600/30 disabled:bg-red-300',
  dark: 'bg-stone-900 text-surface shadow-sm hover:bg-stone-800 hover:shadow-md hover:shadow-black/25 disabled:bg-stone-400',
  success: 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 dark:hover:bg-emerald-500 hover:shadow-md hover:shadow-emerald-600/30 disabled:bg-emerald-300',
};

/** Transição, "afundar" ao clicar e nada disso quando desabilitado. */
const INTERACTIVE =
  'transition duration-150 ease-out motion-safe:active:scale-[0.98] disabled:shadow-none disabled:active:scale-100';

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' | 'xl'; loading?: boolean }) {
  const sizes = { sm: 'h-9 px-3 text-sm', md: 'h-11 px-4', lg: 'h-13 px-5 text-lg', xl: 'h-20 px-6 text-xl' };
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold disabled:cursor-not-allowed',
        INTERACTIVE,
        VARIANTS[variant],
        sizes[size],
        className,
      )}
    >
      {loading && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = 'primary',
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cx('inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 font-semibold', INTERACTIVE, VARIANTS[variant], className)}
    >
      {children}
    </Link>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, type, ...rest },
  ref,
) {
  // Campo de senha ganha o botão de olho para mostrar o que foi digitado.
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const input = (
    <input
      ref={ref}
      {...rest}
      type={isPassword && shown ? 'text' : type}
      className={cx(
        'h-11 w-full rounded-xl border border-stone-300 bg-surface px-3 text-base outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100',
        isPassword && 'pr-11',
        className,
      )}
    />
  );
  if (!isPassword) return input;
  const label = shown ? tr('Ocultar senha', 'Ocultar palavra-passe') : tr('Mostrar senha', 'Mostrar palavra-passe');
  return (
    <div className="relative">
      {input}
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={label}
        aria-pressed={shown}
        title={label}
        disabled={rest.disabled}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-stone-500 transition-colors hover:text-stone-800 disabled:opacity-50"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {shown ? (
            <>
              <path d="M10.6 5.2A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1" />
              <path d="M6.6 6.6A17.300 17.300 0 0 0 2 12s3.500 7 10 7a10.300 10.300 0 0 0 5.400-1.600" />
              <path d="M9.900 9.900a3 3 0 0 0 4.200 4.200" />
              <path d="M3 3l18 18" />
            </>
          ) : (
            <>
              <path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
            </>
          )}
        </svg>
      </button>
    </div>
  );
});

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...rest}
      className={cx(
        'w-full rounded-xl border border-stone-300 bg-surface px-3 py-2.5 text-base outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100',
        className,
      )}
    />
  );
}

interface SelectOption {
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
}

function optionText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(optionText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return optionText(node.props.children);
  return '';
}

/** Lê os <option> (e <optgroup>) passados como filhos, na ordem em que aparecem. */
function selectOptions(children: ReactNode, group?: string, out: SelectOption[] = []): SelectOption[] {
  Children.forEach(children, (child) => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; disabled?: boolean; label?: string }>(child)) return;
    if (child.type === 'option') {
      const label = optionText(child.props.children);
      out.push({ value: String(child.props.value ?? label), label, disabled: !!child.props.disabled, group });
    } else if (child.type === 'optgroup') selectOptions(child.props.children, child.props.label, out);
    else selectOptions(child.props.children, group, out);
  });
  return out;
}

type SelectProps = Pick<
  SelectHTMLAttributes<HTMLSelectElement>,
  'className' | 'children' | 'value' | 'onChange' | 'disabled' | 'id' | 'title' | 'aria-label' | 'aria-labelledby' | 'aria-describedby'
>;

/**
 * Lista de opções com o visual do sistema, no lugar do <select> do navegador. Usa-se como um <select>:
 * `value`, `onChange` (com `e.target.value`) e <option>/<optgroup> como filhos.
 * A lista abre por cima da página (fora de modais e áreas com rolagem) e funciona pelo teclado:
 * setas, Home/End, Enter, Esc e digitar o começo da opção.
 */
export function Select({ className, children, value, onChange, disabled, ...rest }: SelectProps) {
  const options = selectOptions(children);
  const current = String(value ?? '');
  // Como no <select>: valor que não está na lista mostra a primeira opção.
  const selected = Math.max(0, options.findIndex((o) => o.value === current));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();

  const show = () => {
    if (disabled || !options.length) return;
    setActive(selected);
    setOpen(true);
  };
  const hide = () => {
    setOpen(false);
    setPos(null);
  };
  const choose = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    hide();
    button.current?.focus();
    if (o.value !== current) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } } as ChangeEvent<HTMLSelectElement>);
  };
  /** Próxima opção habilitada a partir de `from`, no sentido `step`. */
  const move = (from: number, step: 1 | -1) => {
    for (let i = from; i >= 0 && i < options.length; i += step) if (!options[i].disabled) return setActive(i);
  };

  // Abre para baixo; para cima quando não cabe. Alinha pela direita quando o campo está na metade direita da tela.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 200 && above > below;
    const right = r.left + r.width / 2 > window.innerWidth / 2;
    setPos({
      minWidth: r.width,
      maxWidth: window.innerWidth - 16,
      maxHeight: Math.max(120, Math.min(320, up ? above : below)),
      ...(right ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, r.left) }),
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !list.current?.contains(t)) hide();
    };
    // A lista fica presa à tela: se a página rolar ou mudar de tamanho, fecha em vez de ficar solta.
    const scrolled = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) hide();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('touchstart', outside);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', scrolled, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('touchstart', outside);
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', scrolled, true);
    };
  }, [open]);

  useEffect(() => {
    if (open && pos) list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [open, pos, active]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      return hide();
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      return choose(active);
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      return move(active + (e.key === 'ArrowDown' ? 1 : -1), e.key === 'ArrowDown' ? 1 : -1);
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      return move(e.key === 'Home' ? 0 : options.length - 1, e.key === 'Home' ? 1 : -1);
    }
    // Digitar o começo da opção leva até ela.
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at > 600 ? '' : typed.current.text) + e.key.toLocaleLowerCase(), at: now };
      const i = options.findIndex((o) => !o.disabled && o.label.toLocaleLowerCase().startsWith(typed.current.text));
      if (i >= 0) setActive(i);
    }
  };

  return (
    <>
      <button
        {...rest}
        ref={button}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onKeyDown}
        className={cx(
          'flex h-11 w-full items-center justify-between gap-2 rounded-xl border bg-surface px-3 text-left text-base outline-none transition-colors',
          open ? 'border-brand-500' : 'border-stone-300 hover:border-stone-400 focus-visible:border-brand-500',
          'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-stone-300',
          className,
        )}
      >
        <span className="min-w-0 truncate">{options[selected]?.label}</span>
        <ChevronDown className={cx('h-4 w-4 shrink-0 text-stone-500 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={list}
            id={`${id}-list`}
            role="listbox"
            // Clicar na lista não tira o foco do campo (o teclado continua valendo).
            onMouseDown={(e) => e.preventDefault()}
            style={pos ?? { visibility: 'hidden' }}
            className="fixed z-[70] overflow-y-auto overscroll-contain [scrollbar-width:thin] rounded-xl border border-stone-200 bg-surface py-1 text-sm text-stone-800 shadow-lg shadow-black/10"
          >
            {options.map((o, i) => (
              <Fragment key={i}>
                {o.group && o.group !== options[i - 1]?.group && (
                  <div className="px-3 pb-1 pt-2 text-xs font-semibold text-stone-500" aria-hidden>
                    {o.group}
                  </div>
                )}
                <div
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === selected}
                  aria-disabled={o.disabled || undefined}
                  data-active={i === active ? '' : undefined}
                  onMouseMove={() => !o.disabled && i !== active && setActive(i)}
                  onClick={() => choose(i)}
                  className={cx(
                    'flex min-h-9 cursor-pointer items-center justify-between gap-3 px-3 py-2',
                    o.group && 'pl-5',
                    i === active && 'bg-stone-100',
                    i === selected && 'font-semibold text-stone-900',
                    o.disabled && 'cursor-not-allowed text-stone-400',
                  )}
                >
                  <span className="whitespace-nowrap">{o.label}</span>
                  {i === selected && <Check className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />}
                </div>
              </Fragment>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-stone-700">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-stone-500">{hint}</span>}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}

/** Padding passado em `className` (p-0, p-4, px-…) substitui o padrão: no Tailwind as duas classes juntas não se sobrepõem pela ordem. */
const HAS_PADDING = /(^|\s)p[xytrbl]?-\S+/;

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cx('rounded-2xl border border-stone-200 bg-surface shadow-sm', !HAS_PADDING.test(className ?? '') && 'p-5', className)}>
      {children}
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info' | 'warning'; children: ReactNode }) {
  const styles = {
    error: 'bg-red-50 text-red-800 border-red-200',
    success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    info: 'bg-sky-50 text-sky-800 border-sky-200',
    warning: 'bg-amber-50 text-amber-900 border-amber-200',
  };
  return <div className={cx('rounded-xl border px-4 py-3 text-sm', styles[kind])}>{children}</div>;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx('animate-spin', className ?? 'h-6 w-6')} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/** Depois de quanto tempo carregando aparece o aviso de demora, e quanto a camada espera para não piscar. */
const SLOW_AFTER_MS = 8_000;
const OVERLAY_DELAY_MS = 300;

/** Vira true quando `active` está ligado há pelo menos `ms`; volta a false assim que desliga. */
function useAfter(active: boolean, ms: number) {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!active) return setPassed(false);
    const t = setTimeout(() => setPassed(true), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return active && passed;
}

/** Roda de carregando com o aviso de demora embaixo. */
function LoadingMark({ slow }: { slow: boolean }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 text-brand-600">
      <Spinner className="h-8 w-8" />
      <span className="sr-only">{tr('Carregando', 'A carregar')}</span>
      {slow && <p className="text-sm text-stone-600">{tr('Está demorando mais que o normal…', 'Está a demorar mais do que o normal…')}</p>}
    </div>
  );
}

/** Primeira abertura de uma tela: ainda não há conteúdo, só o carregando no centro. */
export function FullPageSpinner() {
  const slow = useAfter(true, SLOW_AFTER_MS);
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <LoadingMark slow={slow} />
    </div>
  );
}

/**
 * Camada opaca sobre um conteúdo que já está na tela, enquanto ele é atualizado (filtro trocado, página seguinte).
 * Cobre só os filhos, nunca o menu, e o conteúdo fica sem clique até a resposta chegar. Só aparece se a espera
 * passar de um instante, para não piscar. Quem usa trata o erro: a chamada tem tempo máximo (ver `api`).
 */
export function LoadingOverlay({ loading, className, children }: { loading: boolean; className?: string; children: ReactNode }) {
  const shown = useAfter(loading, OVERLAY_DELAY_MS);
  const slow = useAfter(loading, SLOW_AFTER_MS);
  return (
    <div className={cx('relative', className)} aria-busy={loading}>
      <div inert={shown} className={cx('transition-opacity duration-150', shown && 'opacity-40')}>
        {children}
      </div>
      {shown && (
        <div className="absolute inset-0 z-10 rounded-2xl bg-canvas/40">
          {/* Fica no meio da parte visível, mesmo quando o conteúdo é mais alto que a tela. */}
          <div className="sticky top-[35vh] flex justify-center py-6">
            <div className="rounded-2xl border border-stone-200 bg-surface px-6 py-5 shadow-lg shadow-black/10">
              <LoadingMark slow={slow} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Erro ao carregar, com o botão para tentar de novo. */
export function LoadError({ message, onRetry, retrying }: { message: string; onRetry: () => void; retrying?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
      <span>{message}</span>
      <Button size="sm" variant="secondary" loading={retrying} onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 font-extrabold tracking-tight text-accent-600', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/marca.png" alt="" width={45} height={32} className="h-8 w-auto" />
      Acumulaê
    </span>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="safe-bottom max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-surface p-6 shadow-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-4 text-lg font-bold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Badge({ children, color = 'stone' }: { children: ReactNode; color?: 'stone' | 'green' | 'red' | 'amber' | 'brand' }) {
  const c = {
    stone: 'bg-stone-100 text-stone-700',
    green: 'bg-emerald-100 text-emerald-800',
    red: 'bg-red-100 text-red-800',
    amber: 'bg-amber-100 text-amber-900',
    brand: 'bg-brand-100 text-brand-900',
  };
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', c[color])}>{children}</span>;
}

export function TenantAvatar({ name, logoUrl, color, size = 48 }: { name: string; logoUrl?: string | null; color?: string | null; size?: number }) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt={name} width={size} height={size} className="rounded-xl bg-white object-contain" style={{ width: size, height: size }} />;
  }
  return (
    <span
      className="grid place-items-center rounded-xl font-bold text-white"
      style={{ width: size, height: size, background: color ?? '#F26419', fontSize: size / 2.4 }}
    >
      {name.trim()[0]?.toUpperCase()}
    </span>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-7 w-12 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-stone-300')}
    >
      <span
        className={cx('absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform', checked && 'translate-x-5')}
      />
    </button>
  );
}
