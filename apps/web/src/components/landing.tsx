'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BarChart3,
  BellRing,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Gift,
  Mail,
  Palette,
  QrCode,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Star,
  Store,
  User,
  Users,
  WalletCards,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { BASE_CARD_STYLES, CARD_STYLES, cardTheme, type CardStyle } from '@/lib/card-theme';
import { CONTACT_EMAIL, SALES_WHATSAPP, whatsappUrl } from '@/lib/contact';
import { tr } from '@/lib/region';
import { ProgressBar, StampGrid } from './stamps';
import { LinkButton, Logo, Modal, TenantAvatar, cx } from './ui';
import { WhatsAppIcon } from './whatsapp-icon';

/** Contato comercial: o WhatsApp do Acumulaê (SALES_WHATSAPP do deploy) ou, sem número configurado, o e-mail. */
const SALES_EMAIL = CONTACT_EMAIL;
const SALES_SUBJECT = tr('Quero o Acumulaê no meu estabelecimento', 'Quero o Acumulaê no meu negócio');
const SALES_TEXT = tr('Olá! Quero o Acumulaê no meu estabelecimento.', 'Olá! Quero o Acumulaê no meu negócio.');
const SalesIcon = SALES_WHATSAPP ? WhatsAppIcon : Mail;

/** Para quem a página fala: o cliente que junta selos ou o estabelecimento que quer o programa. */
type Audience = 'cliente' | 'estabelecimento';

/** Âncoras que abrem a página já no lado do estabelecimento (para mandar o link a um lojista). */
const BUSINESS_HASHES = ['#estabelecimentos', '#planos'];

/** Página inicial para quem ainda não entrou: duas páginas numa, a do cliente e a do estabelecimento. */
export function Landing() {
  const [audience, setAudienceState] = useState<Audience>('cliente');

  // O lado escolhido fica no endereço (#estabelecimentos), para o link poder ser compartilhado.
  useEffect(() => {
    const hash = window.location.hash;
    if (!BUSINESS_HASHES.includes(hash)) return;
    setAudienceState('estabelecimento');
    if (hash === '#planos') requestAnimationFrame(() => document.getElementById('planos')?.scrollIntoView());
  }, []);

  const setAudience = useCallback((a: Audience, target?: string) => {
    setAudienceState(a);
    window.history.replaceState(null, '', a === 'estabelecimento' ? `#${target ?? 'estabelecimentos'}` : window.location.pathname);
    // Espera a seção existir na tela (a de planos só aparece no lado do estabelecimento).
    requestAnimationFrame(() => {
      const el = target ? document.getElementById(target) : null;
      if (el) el.scrollIntoView({ behavior: 'smooth' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }, []);

  const business = audience === 'estabelecimento';
  return (
    <div className="theme-light relative isolate min-h-dvh overflow-x-clip bg-secondary-50">
      <Glow />
      <TopBar audience={audience} onAudience={setAudience} />
      <main>
        <Hero audience={audience} onAudience={setAudience} />
        <HowItWorks audience={audience} />
        <Benefits audience={audience} />
        {business && <Plans />}
        <OtherSide audience={audience} onAudience={setAudience} />
        <FinalCta audience={audience} />
      </main>
      <Footer />
    </div>
  );
}

/* ───────────────────────── Peças ───────────────────────── */

/** Manchas de cor no fundo do topo (decorativas). */
function Glow() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[46rem] overflow-hidden">
      <div className="absolute -top-40 -left-32 h-[30rem] w-[30rem] rounded-full bg-brand-200/60 blur-3xl" />
      <div className="absolute top-20 -right-40 h-[34rem] w-[34rem] rounded-full bg-secondary-300/60 blur-3xl" />
      <div className="absolute top-[26rem] left-1/3 h-72 w-72 rounded-full bg-accent-100/70 blur-3xl" />
    </div>
  );
}

function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cx('mx-auto w-full max-w-6xl px-5 sm:px-8', className)}>{children}</div>;
}

type SetAudience = (a: Audience, target?: string) => void;

/** Seletor "Sou cliente / Tenho um estabelecimento": troca o conteúdo da página inteira. */
function AudienceSwitch({ audience, onAudience, className }: { audience: Audience; onAudience: SetAudience; className?: string }) {
  const options: Array<{ value: Audience; Icon: LucideIcon; label: string; short: string }> = [
    { value: 'cliente', Icon: User, label: 'Sou cliente', short: 'Cliente' },
    { value: 'estabelecimento', Icon: Store, label: tr('Tenho um estabelecimento', 'Tenho um negócio'), short: tr('Estabelecimento', 'Negócio') },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={tr('Para quem é o Acumulaê', 'Para quem é o Acumulaê')}
      className={cx('inline-flex rounded-2xl border border-stone-200 bg-white p-1 shadow-sm', className)}
    >
      {options.map(({ value, Icon, label, short }) => {
        const on = audience === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onAudience(value)}
            className={cx(
              'flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold whitespace-nowrap transition-colors sm:px-4',
              on ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {/* No celular cabe só a palavra; o nome completo fica para o leitor de tela. */}
            <span className="sm:hidden" aria-hidden>
              {short}
            </span>
            <span className="sr-only sm:not-sr-only">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function TopBar({ audience, onAudience }: { audience: Audience; onAudience: SetAudience }) {
  const business = audience === 'estabelecimento';
  const link = 'rounded-lg px-3 py-2 text-sm font-medium text-stone-600 transition-colors hover:text-stone-900';
  return (
    <header className="sticky top-0 z-30 border-b border-transparent bg-secondary-50/80 backdrop-blur supports-[backdrop-filter]:bg-secondary-50/60">
      <Container className="flex h-16 items-center justify-between">
        <Link href="/" aria-label="Acumulaê, página inicial">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2">
          <button type="button" onClick={() => onAudience(business ? 'cliente' : 'estabelecimento')} className={cx(link, 'hidden md:block')}>
            {business ? 'Para clientes' : tr('Para estabelecimentos', 'Para negócios')}
          </button>
          <button type="button" onClick={() => onAudience('estabelecimento', 'planos')} className={cx(link, 'hidden sm:block')}>
            Planos
          </button>
          {business ? (
            <>
              <Link href="/painel/entrar" className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-stone-700 transition-colors hover:bg-white/70 hover:text-stone-900 sm:block">
                {tr('Acessar o painel', 'Aceder ao painel')}
              </Link>
              <SalesContact className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-sm font-semibold whitespace-nowrap text-white shadow-sm transition hover:bg-brand-strong">
                <SalesIcon className="h-4 w-4" aria-hidden />
                {tr('Fale com a gente', 'Fale connosco')}
              </SalesContact>
            </>
          ) : (
            <>
              <Link href="/entrar" className="rounded-lg px-3 py-2 text-sm font-semibold text-stone-700 transition-colors hover:bg-white/70 hover:text-stone-900">
                Entrar
              </Link>
              <LinkButton href="/cadastro" className="h-9 px-3.5 text-sm">
                Criar conta
              </LinkButton>
            </>
          )}
        </nav>
      </Container>
    </header>
  );
}

/** Palavra do título sublinhada à mão. */
function Underlined({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative whitespace-nowrap text-brand-600">
      {children}
      <svg aria-hidden viewBox="0 0 300 18" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-3 w-full text-brand-200">
        <path d="M3 13C60 4 140 2 297 9" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      </svg>
    </span>
  );
}

const HERO_CHECKS: Record<Audience, string[]> = {
  cliente: tr(
    ['Cadastro em 1 minuto', 'Sem baixar nada da loja', 'Aviso quando ganhar'],
    ['Registo em 1 minuto', 'Nada para instalar da loja', 'Aviso quando ganhar'],
  ),
  estabelecimento: tr(
    ['Sem maquininha nova', 'Funciona no celular da equipe', 'Cartão com a sua marca'],
    ['Sem terminal novo', 'Funciona no telemóvel da equipa', 'Cartão com a sua marca'],
  ),
};

function Hero({ audience, onAudience }: { audience: Audience; onAudience: SetAudience }) {
  const business = audience === 'estabelecimento';
  return (
    <section>
      <Container className="pt-8 lg:pt-10">
        <div className="flex justify-center lg:justify-start">
          <AudienceSwitch audience={audience} onAudience={onAudience} />
        </div>
      </Container>
      {/* A chave refaz a animação de entrada a cada troca de lado. */}
      <Container key={audience} className="grid items-center gap-14 pt-8 pb-20 lg:grid-cols-[1.1fr_1fr] lg:gap-10 lg:pt-10 lg:pb-28">
        <div className="landing-rise space-y-7 text-center lg:text-left">
          <h1 className="text-[2.6rem] leading-[1.05] font-extrabold tracking-tight text-stone-900 sm:text-6xl">
            {business ? (
              <>
                {tr('Faça o cliente voltar.', 'Faça o cliente voltar.')} <Underlined>{tr('E voltar de novo.', 'E voltar outra vez.')}</Underlined>
              </>
            ) : (
              <>
                {tr('Seu cartão fidelidade,', 'O seu cartão de fidelização,')} <Underlined>sem papel.</Underlined>
              </>
            )}
          </h1>
          <p className="mx-auto max-w-xl text-lg text-stone-600 sm:text-xl lg:mx-0">
            {business
              ? tr(
                  'Troque o cartão de papel por um programa de fidelidade digital com a cara do seu negócio. A equipe lança o selo em segundos e você acompanha quem volta, quem sumiu e o que funciona.',
                  'Troque o cartão de papel por um programa de fidelização digital com a imagem do seu negócio. A equipa regista o carimbo em segundos e acompanha quem volta, quem deixou de aparecer e o que funciona.',
                )
              : tr(
                  'Junte selos nos seus lugares favoritos e troque por recompensas. Todos os cartões num app só, e você nunca mais perde o progresso.',
                  'Junte carimbos nos seus sítios favoritos e troque-os por recompensas. Todos os cartões numa só app, sem nunca perder o progresso.',
                )}
          </p>
          <div className="mx-auto flex max-w-sm flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center lg:justify-start">
            {business ? (
              <>
                <SalesContact className="inline-flex h-13 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 text-lg font-semibold whitespace-nowrap text-white shadow-sm transition duration-150 hover:bg-brand-strong hover:shadow-md hover:shadow-brand-600/30 motion-safe:active:scale-[0.98]">
                  <SalesIcon className="h-5 w-5" aria-hidden />
                  {tr('Quero no meu estabelecimento', 'Quero no meu negócio')}
                </SalesContact>
                <button
                  type="button"
                  onClick={() => onAudience('estabelecimento', 'planos')}
                  className="inline-flex h-13 items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-6 text-lg font-semibold whitespace-nowrap text-stone-800 shadow-sm transition duration-150 hover:border-stone-400 hover:bg-stone-50 motion-safe:active:scale-[0.98]"
                >
                  Ver os planos
                </button>
              </>
            ) : (
              <>
                <LinkButton href="/cadastro" className="h-13 px-6 text-lg">
                  {tr('Criar minha conta grátis', 'Criar conta grátis')}
                  <ArrowRight className="h-5 w-5" aria-hidden />
                </LinkButton>
                <LinkButton href="/entrar" variant="secondary" className="h-13 px-6 text-lg">
                  Já tenho conta
                </LinkButton>
              </>
            )}
          </div>
          <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-stone-600 lg:justify-start">
            {HERO_CHECKS[audience].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-emerald-600" strokeWidth={3} aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </div>
        {business ? <BrandShowcase /> : <PhoneMockup />}
      </Container>
    </section>
  );
}

/* ───────────── Cartões de demonstração ───────────── */

interface Demo {
  name: string;
  reward: string;
  primary: string;
  secondary: string | null;
  style: CardStyle;
  icon: string;
  filled: number;
  goal: number;
}

/** Carteira do cliente, no celular do topo. */
const DEMOS: Demo[] = tr(
  [
    { name: 'Pizzaria Bella Massa', reward: '1 pizza broto grátis', primary: '#B91C1C', secondary: '#F59E0B', style: 'CLASSICO', icon: 'pizza', filled: 8, goal: 8 },
    { name: 'Café do Largo', reward: 'Um café especial', primary: '#4A2C1D', secondary: '#C08552', style: 'DEGRADE', icon: 'coffee', filled: 7, goal: 10 },
    { name: 'Burger da Vila', reward: 'Batata frita grande', primary: '#0F766E', secondary: '#FACC15', style: 'LISTRAS', icon: 'hamburger', filled: 3, goal: 6 },
  ],
  [
    { name: 'Pastelaria Flor do Bairro', reward: 'Pastel de nata grátis', primary: '#B91C1C', secondary: '#F59E0B', style: 'CLASSICO', icon: 'cake', filled: 8, goal: 8 },
    { name: 'Café do Largo', reward: 'Galão e torrada', primary: '#4A2C1D', secondary: '#C08552', style: 'DEGRADE', icon: 'coffee', filled: 7, goal: 10 },
    { name: 'Hamburgueria da Ribeira', reward: 'Batatas fritas grandes', primary: '#0F766E', secondary: '#FACC15', style: 'LISTRAS', icon: 'hamburger', filled: 3, goal: 6 },
  ],
);

/** Cartões do lado do estabelecimento: a mesma ideia com marcas e modelos bem diferentes. */
const BRAND_DEMOS: Demo[] = tr(
  [
    { name: 'Sushi Zen', reward: '1 temaki grátis', primary: '#111827', secondary: '#DC2626', style: 'NOITE', icon: 'fish', filled: 6, goal: 10 },
    { name: 'Sorveteria Gelato', reward: 'Casquinha dupla', primary: '#DB2777', secondary: '#38BDF8', style: 'PONTILHADO', icon: 'ice-cream', filled: 4, goal: 8 },
    { name: 'Padaria Trigo', reward: 'Um croissant', primary: '#B45309', secondary: '#1E3A8A', style: 'SUAVE', icon: 'croissant', filled: 5, goal: 6 },
  ],
  [
    { name: 'Sushi Zen', reward: '1 temaki grátis', primary: '#111827', secondary: '#DC2626', style: 'NOITE', icon: 'fish', filled: 6, goal: 10 },
    { name: 'Gelataria Gelato', reward: 'Cone duplo', primary: '#DB2777', secondary: '#38BDF8', style: 'PONTILHADO', icon: 'ice-cream', filled: 4, goal: 8 },
    { name: 'Padaria Trigo', reward: 'Um croissant', primary: '#B45309', secondary: '#1E3A8A', style: 'SUAVE', icon: 'croissant', filled: 5, goal: 6 },
  ],
);

function DemoCard({ d, className }: { d: Demo; className?: string }) {
  const th = cardTheme({ primaryColor: d.primary, secondaryColor: d.secondary, cardStyle: d.style });
  const complete = d.filled >= d.goal;
  return (
    <div
      className={cx('overflow-hidden rounded-2xl border-2 bg-white shadow-sm', complete && 'card-complete', className)}
      style={{ borderColor: th.border }}
    >
      <div className="flex items-center gap-2.5 px-3 py-2.5" style={th.header}>
        <TenantAvatar name={d.name} color={th.avatar} size={32} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{d.name}</p>
          <p className="truncate text-[11px] opacity-85">{d.reward}</p>
        </div>
        <span className="text-lg font-extrabold tabular-nums">
          {d.filled}
          <span className="text-xs opacity-80">/{d.goal}</span>
        </span>
      </div>
      <div className="space-y-2.5 px-3 py-3">
        <ProgressBar value={d.filled} max={d.goal} color={th.accent} />
        <StampGrid filled={d.filled} goal={d.goal} color={th.accent} checkColor={th.accentFg} icon={d.icon} size="sm" complete={complete} />
        {complete && (
          <p className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold" style={{ background: `${th.accent}14`, color: th.accent }}>
            <Gift className="h-3.5 w-3.5" aria-hidden />
            {tr('Recompensa liberada! Mostre no caixa.', 'Recompensa desbloqueada! Mostre ao balcão.')}
          </p>
        )}
      </div>
    </div>
  );
}

/** Aviso flutuante ao redor das ilustrações do topo. */
function FloatingNote({ className, tone, Icon, title, text }: { className: string; tone: 'brand' | 'emerald'; Icon: LucideIcon; title: string; text?: string }) {
  return (
    <div className={cx('landing-float absolute z-20 flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-white/95 px-3 py-2.5 shadow-xl', className)}>
      <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white', tone === 'brand' ? 'bg-brand-600' : 'bg-emerald-600')}>
        <Icon className="h-4.5 w-4.5" />
      </span>
      <div className="text-left">
        <p className="text-xs font-semibold text-stone-900">{title}</p>
        {text && <p className="text-[11px] text-stone-500">{text}</p>}
      </div>
    </div>
  );
}

function PhoneMockup() {
  return (
    <div className="landing-rise relative mx-auto w-full max-w-[22rem] [animation-delay:120ms]" aria-hidden>
      {/* Brilho atrás do aparelho */}
      <div className="absolute inset-8 -z-10 rounded-[3rem] bg-brand-600/25 blur-3xl" />

      <div className="rounded-[2.75rem] bg-stone-900 p-2.5 shadow-2xl shadow-stone-900/30 ring-1 ring-stone-700">
        <div className="relative overflow-hidden rounded-[2.2rem] bg-secondary-50">
          <div className="absolute top-2 left-1/2 z-10 h-5 w-24 -translate-x-1/2 rounded-full bg-stone-900" />
          <div className="space-y-3 px-4 pt-10 pb-5">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-xs text-stone-500">Olá, Ana!</p>
                <p className="text-lg font-bold text-stone-900">{tr('Seus cartões', 'Os seus cartões')}</p>
              </div>
              <span className="flex items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-[11px] font-semibold text-white">
                <QrCode className="h-3.5 w-3.5" />
                {tr('Meu QR', 'O meu QR')}
              </span>
            </div>
            {DEMOS.map((d) => (
              <DemoCard key={d.name} d={d} />
            ))}
          </div>
        </div>
      </div>

      <FloatingNote
        className="top-3 -left-4 sm:-left-24"
        tone="brand"
        Icon={BellRing}
        title={tr('Pizza broto liberada!', 'Pastel de nata desbloqueado!')}
        text={`${DEMOS[0].name} · agora`}
      />
      <FloatingNote
        className="-right-3 -bottom-5 [animation-delay:1.4s] sm:-right-10"
        tone="emerald"
        Icon={Check}
        title={tr('+1 selo no Café do Largo', '+1 carimbo no Café do Largo')}
      />
    </div>
  );
}

/** Ilustração do lado do estabelecimento: o mesmo cartão com três marcas e modelos diferentes. */
function BrandShowcase() {
  return (
    <div className="landing-rise relative mx-auto w-full max-w-[22rem] pt-6 pb-10 [animation-delay:120ms]" aria-hidden>
      <div className="absolute inset-8 -z-10 rounded-[3rem] bg-brand-600/25 blur-3xl" />
      <div className="space-y-4">
        <DemoCard d={BRAND_DEMOS[0]} className="-rotate-2 shadow-xl" />
        <DemoCard d={BRAND_DEMOS[1]} className="translate-x-4 rotate-1 shadow-xl sm:translate-x-8" />
        <DemoCard d={BRAND_DEMOS[2]} className="-rotate-1 shadow-xl" />
      </div>
      <FloatingNote
        className="-top-2 -left-4 sm:-left-20"
        tone="emerald"
        Icon={ScanLine}
        title={tr('Selo lançado no caixa', 'Carimbo registado ao balcão')}
        text={tr('Pelo QR do cliente, em segundos', 'Pelo QR do cliente, em segundos')}
      />
      <FloatingNote
        className="-right-3 bottom-0 [animation-delay:1.4s] sm:-right-10"
        tone="brand"
        Icon={BellRing}
        title={tr('Aviso enviado aos clientes', 'Aviso enviado aos clientes')}
        text={tr('Para quem não aparece há 30 dias', 'Para quem não aparece há 30 dias')}
      />
    </div>
  );
}

/* ───────────── Seções ───────────── */

function SectionTitle({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold tracking-wider text-brand-700 uppercase">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">{title}</h2>
      {text && <p className="mt-3 text-lg text-stone-600">{text}</p>}
    </div>
  );
}

interface Item {
  Icon: LucideIcon;
  title: string;
  text: string;
}

const STEPS: Record<Audience, Item[]> = {
  cliente: tr(
    [
      { Icon: Smartphone, title: 'Crie sua conta', text: 'Grátis, em menos de um minuto. Funciona direto no navegador do celular.' },
      { Icon: QrCode, title: 'Mostre o QR no caixa', text: 'Mostre seu QR, leia o do atendente ou informe seu telefone. Os selos entram na hora.' },
      { Icon: Gift, title: 'Ganhe a recompensa', text: 'Completou o cartão? O app avisa, e é só resgatar na próxima visita.' },
    ],
    [
      { Icon: Smartphone, title: 'Crie a sua conta', text: 'Grátis, em menos de um minuto. Funciona diretamente no navegador do telemóvel.' },
      { Icon: QrCode, title: 'Mostre o QR ao balcão', text: 'Mostre o seu QR, leia o do operador ou indique o seu telemóvel. Os carimbos entram na hora.' },
      { Icon: Gift, title: 'Ganhe a recompensa', text: 'Completou o cartão? A app avisa e basta resgatar na próxima visita.' },
    ],
  ),
  estabelecimento: tr(
    [
      { Icon: Palette, title: 'Monte o seu cartão', text: 'Logo, cores, modelo e selo com a sua marca. Defina a meta e a recompensa: por visita ou por valor gasto.' },
      { Icon: QrCode, title: 'Lance no caixa', text: 'O atendente lê o QR do cliente, mostra um QR para ele ler ou digita o telefone. Leva segundos, no celular que a equipe já usa.' },
      { Icon: BarChart3, title: 'Acompanhe e chame de volta', text: 'Veja quem voltou, quem sumiu e quantas recompensas saíram. Mande um aviso e traga o cliente de novo.' },
    ],
    [
      { Icon: Palette, title: 'Monte o seu cartão', text: 'Logótipo, cores, modelo e carimbo com a sua marca. Defina a meta e a recompensa: por visita ou por valor gasto.' },
      { Icon: QrCode, title: 'Registe ao balcão', text: 'O operador lê o QR do cliente, mostra um QR para ele ler ou escreve o telemóvel. Demora segundos, no telemóvel que a equipa já usa.' },
      { Icon: BarChart3, title: 'Acompanhe e volte a chamar', text: 'Veja quem voltou, quem deixou de aparecer e quantas recompensas saíram. Envie um aviso e traga o cliente de volta.' },
    ],
  ),
};

function HowItWorks({ audience }: { audience: Audience }) {
  return (
    <section className="border-y border-stone-200/70 bg-white py-20 sm:py-24">
      <Container>
        <SectionTitle eyebrow="Como funciona" title={tr('Três passos e pronto', 'Três passos e já está')} />
        <ol className="mt-14 grid gap-6 md:grid-cols-3">
          {STEPS[audience].map(({ Icon, title, text }, i) => (
            <li key={title} className="relative rounded-3xl border border-stone-200 bg-secondary-50/60 p-6 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-stone-900/5">
              <span className="absolute top-5 right-6 text-5xl font-extrabold text-stone-200/80 tabular-nums select-none">{i + 1}</span>
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-600 text-white shadow-md shadow-brand-600/30">
                <Icon className="h-6 w-6" aria-hidden />
              </span>
              <h3 className="mt-5 text-lg font-bold text-stone-900">{title}</h3>
              <p className="mt-1.5 text-stone-600">{text}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

const BENEFITS: Record<Audience, Item[]> = {
  cliente: tr(
    [
      { Icon: WalletCards, title: 'Todos os cartões num lugar', text: 'Pizzaria, café, hamburgueria: cada um com a sua cara, todos numa carteira só.' },
      { Icon: ShieldCheck, title: 'Nada se perde', text: 'Esqueceu a carteira? Trocou de celular? Seus selos ficam guardados na sua conta.' },
      { Icon: BellRing, title: 'Aviso na hora', text: 'Receba uma notificação a cada selo e quando a recompensa estiver liberada.' },
      { Icon: ScanLine, title: 'Do seu jeito no caixa', text: 'Mostre seu QR, leia o do atendente com a câmera ou só diga o seu telefone.' },
      { Icon: Smartphone, title: 'Sem baixar da loja', text: 'Abre no navegador e, se quiser, vira um ícone na tela do celular.' },
      { Icon: Gift, title: 'Sem custo para você', text: 'Para o cliente o Acumulaê é grátis, sempre. É só consumir e acumular.' },
    ],
    [
      { Icon: WalletCards, title: 'Todos os cartões num só lugar', text: 'Pastelaria, café, hamburgueria: cada um com a sua imagem, todos numa só carteira.' },
      { Icon: ShieldCheck, title: 'Nada se perde', text: 'Esqueceu-se da carteira? Mudou de telemóvel? Os seus carimbos ficam guardados na sua conta.' },
      { Icon: BellRing, title: 'Aviso na hora', text: 'Receba uma notificação a cada carimbo e quando a recompensa estiver desbloqueada.' },
      { Icon: ScanLine, title: 'Como preferir ao balcão', text: 'Mostre o seu QR, leia o do operador com a câmara ou diga apenas o seu telemóvel.' },
      { Icon: Smartphone, title: 'Nada para instalar da loja', text: 'Abre no navegador e, se quiser, fica como um ícone no ecrã do telemóvel.' },
      { Icon: Gift, title: 'Sem custos para si', text: 'Para o cliente, o Acumulaê é sempre grátis. Basta consumir e acumular.' },
    ],
  ),
  estabelecimento: tr(
    [
      { Icon: Palette, title: 'Cartão com a sua marca', text: `Logo, duas cores, ${CARD_STYLES.length} modelos de cartão e o ícone do selo (ou a sua própria imagem).` },
      { Icon: QrCode, title: 'Caixa sem fila', text: 'QR do cliente, QR temporário ou telefone. Sem maquininha nova e sem instalar nada no balcão.' },
      { Icon: Gift, title: 'Programa do seu jeito', text: 'Selo por visita ou por valor gasto, com a meta e a recompensa que você definir. Dá para ter mais de um programa.' },
      { Icon: BellRing, title: 'Chame o cliente de volta', text: 'Notificações no celular para todos, para os aniversariantes do mês ou para quem sumiu há 30, 60 ou 90 dias.' },
      { Icon: BarChart3, title: 'Números que mostram o retorno', text: 'Clientes novos e os que voltaram, selos, recompensas liberadas e resgatadas, mês a mês e por unidade.' },
      { Icon: Users, title: 'Equipe sob controle', text: 'Cada atendente com o seu acesso. Histórico de todos os lançamentos, estorno com motivo e relatório por funcionário.' },
      { Icon: FileSpreadsheet, title: 'Sua base de clientes', text: 'Lista de clientes com o progresso de cada um e exportação em planilha (CSV) de quem aceitou receber promoções.' },
      { Icon: Store, title: 'Uma unidade ou uma rede', text: 'O selo vale em todas as unidades, e o painel da rede compara o movimento de cada uma.' },
    ],
    [
      { Icon: Palette, title: 'Cartão com a sua marca', text: `Logótipo, duas cores, ${CARD_STYLES.length} modelos de cartão e o ícone do carimbo (ou a sua própria imagem).` },
      { Icon: QrCode, title: 'Balcão sem filas', text: 'QR do cliente, QR temporário ou telemóvel. Sem terminal novo e sem instalar nada no balcão.' },
      { Icon: Gift, title: 'Programa à sua medida', text: 'Carimbo por visita ou por valor gasto, com a meta e a recompensa que definir. Pode ter mais de um programa.' },
      { Icon: BellRing, title: 'Volte a chamar o cliente', text: 'Notificações no telemóvel para todos, para os aniversariantes do mês ou para quem não aparece há 30, 60 ou 90 dias.' },
      { Icon: BarChart3, title: 'Números que mostram o retorno', text: 'Clientes novos e os que voltaram, carimbos, recompensas desbloqueadas e resgatadas, mês a mês e por unidade.' },
      { Icon: Users, title: 'Equipa sob controlo', text: 'Cada operador com o seu acesso. Histórico de todos os registos, estorno com motivo e relatório por funcionário.' },
      { Icon: FileSpreadsheet, title: 'A sua base de clientes', text: 'Lista de clientes com o progresso de cada um e exportação em folha de cálculo (CSV) de quem aceitou receber promoções.' },
      { Icon: Store, title: 'Uma unidade ou uma rede', text: 'O carimbo vale em todas as unidades, e o painel da rede compara o movimento de cada uma.' },
    ],
  ),
};

function Benefits({ audience }: { audience: Audience }) {
  const business = audience === 'estabelecimento';
  return (
    <section className="py-20 sm:py-24">
      <Container>
        <SectionTitle
          eyebrow={tr('Por que usar', 'Porquê usar')}
          title={
            business
              ? tr('Tudo para o cliente voltar', 'Tudo para o cliente voltar')
              : tr('Fidelidade que cabe no bolso', 'Fidelização que cabe no bolso')
          }
          text={
            business
              ? tr(
                  'Do cartão com a sua marca ao aviso que traz o cliente de volta, num painel só.',
                  'Do cartão com a sua marca ao aviso que traz o cliente de volta, num só painel.',
                )
              : tr(
                  'Chega de cartãozinho amassado, carimbo borrado e cartão esquecido em casa.',
                  'Acabaram-se os cartões amarrotados, os carimbos borrados e o cartão esquecido em casa.',
                )
          }
        />
        <div className={cx('mt-14 grid gap-5 sm:grid-cols-2', business ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
          {BENEFITS[audience].map(({ Icon, title, text }) => (
            <div key={title} className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                <Icon className="h-5.5 w-5.5" aria-hidden />
              </span>
              <h3 className="mt-4 font-bold text-stone-900">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-stone-600">{text}</p>
            </div>
          ))}
        </div>
        {business && (
          <p className="mt-6 text-center text-sm text-stone-500">
            {tr('O que cada plano inclui está logo abaixo.', 'O que cada plano inclui está logo abaixo.')}
          </p>
        )}
      </Container>
    </section>
  );
}

/* ───────────── Planos ───────────── */

interface PlanCard {
  name: string;
  tagline: string;
  /** "Tudo do plano anterior, e mais:" */
  lead?: string;
  features: string[];
  featured?: boolean;
}

/**
 * O que cada plano inclui, sem preço (o valor é combinado pelo contato). Texto fixo: espelha a grade padrão de
 * apps/api/src/plans/plans.ts (Essencial, Profissional e Rede) e o Básico, criado na plataforma (/plataforma),
 * que só existe no banco. Se a grade mudar na plataforma, atualize aqui.
 */
const PLANS: PlanCard[] = tr(
  [
    {
      name: 'Básico',
      tagline: 'Para dar o primeiro passo.',
      features: [
        '1 programa de fidelidade',
        '1 unidade',
        '1 acesso, o do gestor',
        'Caixa com QR do cliente, QR temporário e telefone',
        'Painel com clientes, histórico e números do mês',
        `Cartão com logo, duas cores e ${BASE_CARD_STYLES} modelos`,
        '1 ícone de selo',
        '1 notificação aos clientes por mês',
        'Suporte por e-mail',
      ],
    },
    {
      name: 'Essencial',
      tagline: 'Para começar a fidelizar.',
      lead: 'Tudo do Básico, e mais:',
      features: ['Gestor e mais 1 funcionário', '5 ícones de selo', '3 notificações aos clientes por mês'],
    },
    {
      name: 'Profissional',
      tagline: 'Para quem quer trazer o cliente de volta.',
      lead: 'Tudo do Essencial, e mais:',
      featured: true,
      features: [
        'Até 3 programas ativos ao mesmo tempo',
        'Até 5 funcionários',
        `${CARD_STYLES.length} modelos de cartão e 15 ícones de selo`,
        'Sua própria imagem no selo',
        '5 notificações por mês, também só para aniversariantes ou para quem sumiu',
        'Indicadores de retorno com gráficos e meses anteriores',
        'Relatório por funcionário',
        'Exportação dos clientes em planilha (CSV)',
        'Unidades adicionais à parte',
        'Suporte por WhatsApp',
      ],
    },
    {
      name: 'Rede',
      tagline: 'Para quem tem várias unidades.',
      lead: 'Tudo do Profissional, e mais:',
      features: [
        '3 unidades inclusas, com adicionais à parte',
        'Programas e funcionários ilimitados',
        'Painel da rede, que compara as unidades',
        '8 notificações por mês para cada unidade',
        'Suporte prioritário por WhatsApp',
      ],
    },
  ],
  [
    {
      name: 'Básico',
      tagline: 'Para dar o primeiro passo.',
      features: [
        '1 programa de fidelização',
        '1 unidade',
        '1 acesso, o do gestor',
        'Balcão com QR do cliente, QR temporário e telemóvel',
        'Painel com clientes, histórico e números do mês',
        `Cartão com logótipo, duas cores e ${BASE_CARD_STYLES} modelos`,
        '1 ícone de carimbo',
        '1 notificação aos clientes por mês',
        'Suporte por e-mail',
      ],
    },
    {
      name: 'Essencial',
      tagline: 'Para começar a fidelizar.',
      lead: 'Tudo do Básico, e mais:',
      features: ['Gestor e mais 1 funcionário', '5 ícones de carimbo', '3 notificações aos clientes por mês'],
    },
    {
      name: 'Profissional',
      tagline: 'Para quem quer trazer o cliente de volta.',
      lead: 'Tudo do Essencial, e mais:',
      featured: true,
      features: [
        'Até 3 programas ativos em simultâneo',
        'Até 5 funcionários',
        `${CARD_STYLES.length} modelos de cartão e 15 ícones de carimbo`,
        'A sua própria imagem no carimbo',
        '5 notificações por mês, também só para aniversariantes ou para quem deixou de aparecer',
        'Indicadores de retorno com gráficos e meses anteriores',
        'Relatório por funcionário',
        'Exportação dos clientes em folha de cálculo (CSV)',
        'Unidades adicionais à parte',
        'Suporte por WhatsApp',
      ],
    },
    {
      name: 'Rede',
      tagline: 'Para quem tem várias unidades.',
      lead: 'Tudo do Profissional, e mais:',
      features: [
        '3 unidades incluídas, com adicionais à parte',
        'Programas e funcionários ilimitados',
        'Painel da rede, que compara as unidades',
        '8 notificações por mês para cada unidade',
        'Suporte prioritário por WhatsApp',
      ],
    },
  ],
);

function Plans() {
  return (
    <section id="planos" className="scroll-mt-20 border-y border-stone-200/70 bg-white py-20 sm:py-24">
      <Container>
        <SectionTitle
          eyebrow="Planos"
          title={tr('Um plano para cada momento do seu negócio', 'Um plano para cada momento do seu negócio')}
          text={tr(
            'Veja o que cada um inclui e fale com a gente: ajudamos a escolher e passamos os valores.',
            'Veja o que cada um inclui e fale connosco: ajudamos a escolher e indicamos os valores.',
          )}
        />
        <div className="mt-14 grid items-start gap-6 sm:grid-cols-2 xl:grid-cols-4 xl:gap-5">
          {PLANS.map((p) => (
            <div
              key={p.name}
              className={cx(
                'relative flex flex-col rounded-3xl p-6 sm:p-7 xl:p-6',
                p.featured ? 'bg-stone-900 text-white shadow-2xl shadow-stone-900/20 xl:-mt-4 xl:pb-9' : 'border border-stone-200 bg-secondary-50/60 text-stone-900',
              )}
            >
              {p.featured && (
                <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-brand-600 px-3 py-1 text-xs font-semibold text-white shadow-md shadow-brand-600/30">
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden />
                  Mais escolhido
                </span>
              )}
              <h3 className="text-2xl font-extrabold tracking-tight">{p.name}</h3>
              <p className={cx('mt-1', p.featured ? 'text-stone-300' : 'text-stone-600')}>{p.tagline}</p>
              {p.lead && <p className={cx('mt-5 text-sm font-semibold', p.featured ? 'text-brand-200' : 'text-brand-700')}>{p.lead}</p>}
              <ul className={cx('space-y-2.5 text-sm', p.lead ? 'mt-3' : 'mt-5')}>
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <Check className={cx('mt-0.5 h-4 w-4 shrink-0', p.featured ? 'text-brand-200' : 'text-emerald-600')} strokeWidth={3} aria-hidden />
                    <span className={p.featured ? 'text-stone-100' : 'text-stone-700'}>{f}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-7 flex-1" />
              <SalesContact
                text={tr(`Olá! Tenho interesse no plano ${p.name} do Acumulaê.`, `Olá! Tenho interesse no plano ${p.name} do Acumulaê.`)}
                className={cx(
                  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl px-5 font-semibold whitespace-nowrap transition duration-150 motion-safe:active:scale-[0.98]',
                  p.featured
                    ? 'bg-brand-600 text-white shadow-sm hover:bg-brand-strong hover:shadow-md hover:shadow-brand-600/30'
                    : 'border border-stone-300 bg-white text-stone-900 hover:border-stone-400 hover:bg-stone-50',
                )}
              >
                <SalesIcon className="h-4.5 w-4.5" aria-hidden />
                {tr('Entrar em contato', 'Entrar em contacto')}
              </SalesContact>
            </div>
          ))}
        </div>
        <p className="mt-8 text-center text-sm text-stone-500">
          {tr(
            'Para os clientes do seu estabelecimento, o Acumulaê é sempre grátis.',
            'Para os clientes do seu negócio, o Acumulaê é sempre grátis.',
          )}
        </p>
      </Container>
    </section>
  );
}

/** Convite para ver o outro lado da página (o cliente que tem um negócio, o lojista que também é cliente). */
function OtherSide({ audience, onAudience }: { audience: Audience; onAudience: SetAudience }) {
  const business = audience === 'estabelecimento';
  return (
    <section className={cx('pb-20 sm:pb-24', business && 'pt-20 sm:pt-24')}>
      <Container>
        <div className="relative overflow-hidden rounded-[2rem] bg-stone-900 px-6 py-10 text-white sm:px-12 sm:py-12">
          <div aria-hidden className="absolute -top-24 -right-24 h-80 w-80 rounded-full bg-brand-600/40 blur-3xl" />
          <div aria-hidden className="absolute -bottom-32 left-10 h-72 w-72 rounded-full bg-accent-600/40 blur-3xl" />
          <div className="relative flex flex-col items-start gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-brand-200 ring-1 ring-white/15">
                {business ? <User className="h-4 w-4" aria-hidden /> : <Store className="h-4 w-4" aria-hidden />}
                {business ? 'Para clientes' : tr('Para estabelecimentos', 'Para negócios')}
              </span>
              <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">
                {business
                  ? tr('Quer só juntar selos nos seus lugares favoritos?', 'Quer apenas juntar carimbos nos seus sítios favoritos?')
                  : tr('Tem um estabelecimento? Faça o cliente voltar.', 'Tem um negócio? Faça o cliente voltar.')}
              </h2>
              <p className="mt-2 text-lg text-stone-300">
                {business
                  ? tr('Veja como o Acumulaê funciona para quem é cliente.', 'Veja como o Acumulaê funciona para quem é cliente.')
                  : tr(
                      'Troque o cartão de papel por um programa de fidelidade digital, com a sua marca e sem maquininha nova.',
                      'Troque o cartão de papel por um programa de fidelização digital, com a sua marca e sem terminal novo.',
                    )}
              </p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row lg:shrink-0">
              <button
                type="button"
                onClick={() => onAudience(business ? 'cliente' : 'estabelecimento')}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 font-semibold whitespace-nowrap text-white shadow-sm transition duration-150 hover:bg-brand-strong hover:shadow-md hover:shadow-brand-600/30 motion-safe:active:scale-[0.98]"
              >
                {business ? 'Ver como cliente' : tr('Ver para estabelecimentos', 'Ver para negócios')}
                <ArrowRight className="h-4.5 w-4.5" aria-hidden />
              </button>
              {!business && (
                <button
                  type="button"
                  onClick={() => onAudience('estabelecimento', 'planos')}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl px-5 font-semibold whitespace-nowrap text-white ring-1 ring-white/25 transition duration-150 hover:bg-white/10 motion-safe:active:scale-[0.98]"
                >
                  Ver os planos
                </button>
              )}
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

function FinalCta({ audience }: { audience: Audience }) {
  const business = audience === 'estabelecimento';
  const button =
    'mt-8 inline-flex h-13 items-center justify-center gap-2 rounded-xl bg-white px-7 text-lg font-semibold text-brand-700 shadow-md transition duration-150 hover:bg-brand-50 motion-safe:active:scale-[0.98]';
  return (
    <section className="pb-20 sm:pb-24">
      <Container>
        <div className="rounded-[2rem] bg-gradient-to-br from-brand-600 to-brand-700 px-6 py-12 text-center text-white shadow-xl shadow-brand-600/25 sm:py-16">
          <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
            {business
              ? tr('Seu programa de fidelidade pode começar esta semana.', 'O seu programa de fidelização pode começar esta semana.')
              : tr('Seu próximo prêmio começa no próximo café.', 'O seu próximo prémio começa no próximo café.')}
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-lg text-brand-50/90">
            {business
              ? tr(
                  'Conte um pouco sobre o seu estabelecimento e a gente ajuda a montar o cartão e a escolher o plano.',
                  'Conte-nos um pouco sobre o seu negócio e ajudamos a montar o cartão e a escolher o plano.',
                )
              : tr('Crie sua conta e comece a acumular na primeira visita.', 'Crie a sua conta e comece a acumular logo na primeira visita.')}
          </p>
          {business ? (
            <>
              <div>
                <SalesContact className={button}>
                  <SalesIcon className="h-5 w-5" aria-hidden />
                  {tr('Fale com a gente', 'Fale connosco')}
                </SalesContact>
              </div>
              <p className="mt-5 text-sm text-brand-50/90">
                {tr('Já é parceiro?', 'Já é parceiro?')}{' '}
                <Link href="/painel/entrar" className="font-semibold underline underline-offset-2">
                  {tr('Acessar o painel', 'Aceder ao painel')}
                </Link>
              </p>
            </>
          ) : (
            <Link href="/cadastro" className={button}>
              {tr('Criar minha conta grátis', 'Criar conta grátis')}
              <ArrowRight className="h-5 w-5" aria-hidden />
            </Link>
          )}
        </div>
      </Container>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-stone-200 bg-white/60">
      <Container className="flex flex-col items-center justify-between gap-4 py-8 text-sm text-stone-500 sm:flex-row">
        <div className="flex items-center gap-3">
          <Logo className="text-base" />
          <span>© {new Date().getFullYear()}</span>
        </div>
        <nav className="flex flex-wrap justify-center gap-x-5 gap-y-2">
          <Link href="/termos" className="transition-colors hover:text-stone-800 hover:underline">
            {tr('Termos de Uso', 'Termos de Utilização')}
          </Link>
          <Link href="/privacidade" className="transition-colors hover:text-stone-800 hover:underline">
            Privacidade
          </Link>
          <Link href="/painel/entrar" className="transition-colors hover:text-stone-800 hover:underline">
            Painel do estabelecimento
          </Link>
          <SalesContact className="transition-colors hover:text-stone-800 hover:underline">{tr('Contato comercial', 'Contacto comercial')}</SalesContact>
        </nav>
      </Container>
    </footer>
  );
}

/**
 * Contato comercial. Com o WhatsApp do Acumulaê configurado, abre a conversa com a mensagem já escrita (`text`).
 * Sem ele, vai por e-mail: um link mailto: puro não faz nada quando o aparelho não tem app de e-mail configurado
 * (comum no Windows), então o botão abre opções: app de e-mail, Gmail ou copiar o endereço.
 */
function SalesContact({ className, text = SALES_TEXT, children }: { className?: string; text?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (SALES_WHATSAPP) {
    return (
      <a href={whatsappUrl(SALES_WHATSAPP, text)} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }

  const query = `subject=${encodeURIComponent(SALES_SUBJECT)}&body=${encodeURIComponent(text)}`;
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${SALES_EMAIL}&su=${encodeURIComponent(SALES_SUBJECT)}&body=${encodeURIComponent(text)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SALES_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* sem permissão de área de transferência: o endereço continua visível para copiar à mão */
    }
  };
  const option = 'flex h-12 w-full items-center gap-3 rounded-xl border border-stone-200 px-4 text-left font-semibold text-stone-800 transition hover:border-stone-300 hover:bg-stone-50';
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      {/* No body: fora do bloco escuro (que deixaria o texto branco) e acima do cabeçalho fixo. */}
      {mounted &&
        createPortal(
          <div className="text-stone-900">
            <Modal open={open} onClose={() => setOpen(false)} title={tr('Fale com a gente', 'Fale connosco')}>
              <p className="text-stone-600">
                {tr(
                  'Conte um pouco sobre o seu estabelecimento e a gente responde por e-mail.',
                  'Conte-nos um pouco sobre o seu negócio e respondemos por e-mail.',
                )}
              </p>
              <p className="mt-3 rounded-xl bg-secondary-50 px-4 py-3 text-center font-semibold text-stone-900 select-all">{SALES_EMAIL}</p>
              <div className="mt-4 grid gap-2">
                <a href={gmail} target="_blank" rel="noopener noreferrer" className={option}>
                  <ExternalLink className="h-5 w-5 text-brand-600" aria-hidden />
                  Escrever pelo Gmail
                </a>
                <a href={`mailto:${SALES_EMAIL}?${query}`} className={option}>
                  <Mail className="h-5 w-5 text-brand-600" aria-hidden />
                  {tr('Abrir meu app de e-mail', 'Abrir a minha app de e-mail')}
                </a>
                <button type="button" onClick={copy} className={option}>
                  {copied ? <Check className="h-5 w-5 text-emerald-600" strokeWidth={3} aria-hidden /> : <Copy className="h-5 w-5 text-brand-600" aria-hidden />}
                  {copied ? 'E-mail copiado!' : 'Copiar o e-mail'}
                </button>
              </div>
            </Modal>
          </div>,
          document.body,
        )}
    </>
  );
}
