'use client';

import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePanel } from '@/components/panel-context';
import { Badge, Button, Card, Modal } from '@/components/ui';
import { WhatsAppIcon } from '@/components/whatsapp-icon';
import { SALES_WHATSAPP, salesContactUrl } from '@/lib/contact';
import { tr } from '@/lib/region';
import { UPCOMING_SERVICES } from '@/lib/services';

export default function ServicesPage() {
  // Serviço aberto no modal. O resumo de Indicadores chega com o serviço no endereço (/painel/servicos#catalogo).
  const [openKey, setOpenKey] = useState<string | null>(null);
  useEffect(() => {
    const key = window.location.hash.slice(1);
    if (UPCOMING_SERVICES.some((s) => s.key === key)) setOpenKey(key);
  }, []);
  const open = UPCOMING_SERVICES.find((s) => s.key === openKey);

  const tenantName = usePanel().me.context?.tenantName ?? '';
  const from = tenantName ? `Sou do ${tenantName}` : 'Uso o Acumulaê';
  const link = (subject: string, wish: string) => salesContactUrl(subject, `Olá! ${from} e ${wish}`);
  const channel = SALES_WHATSAPP ? 'WhatsApp' : 'e-mail';

  return (
    <div className="space-y-6">
      {/* Abertura */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 to-brand-deep p-6 text-white shadow-sm sm:p-8">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          Em breve
        </span>
        <h1 className="mt-3 max-w-2xl text-2xl font-extrabold leading-tight sm:text-3xl">
          Novos serviços para o seu cliente voltar mais vezes
        </h1>
        <p className="mt-2 max-w-2xl text-white/90">
          {tr(
            `O cartão fidelidade é só o começo. Estamos preparando ${UPCOMING_SERVICES.length} serviços que usam a base de clientes que você já tem no Acumulaê. Diga quais interessam ao seu negócio: os mais pedidos saem primeiro.`,
            `O cartão de fidelidade é só o começo. Estamos a preparar ${UPCOMING_SERVICES.length} serviços que usam a base de clientes que já tem no Acumulaê. Diga quais interessam ao seu negócio: os mais pedidos saem primeiro.`,
          )}
        </p>
        <ul className="mt-5 flex flex-wrap gap-2">
          {UPCOMING_SERVICES.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => setOpenKey(s.key)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-sm font-medium transition-colors hover:bg-white/25"
              >
                <s.icon className="h-4 w-4" aria-hidden />
                {s.title}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Serviços: cards resumidos; os detalhes abrem no modal. */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {UPCOMING_SERVICES.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setOpenKey(s.key)}
            aria-haspopup="dialog"
            className="group flex flex-col rounded-2xl border border-stone-200 bg-surface p-5 text-left shadow-sm outline-none transition duration-200 ease-out hover:-translate-y-1 hover:border-brand-300 hover:shadow-lg hover:shadow-black/10 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-100 motion-safe:active:translate-y-0 motion-safe:active:scale-[0.99]"
          >
            <div className="flex w-full items-start justify-between gap-3">
              <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl transition-transform duration-200 group-hover:scale-110 ${s.tone}`}>
                <s.icon className="h-6 w-6" aria-hidden />
              </span>
              <Badge color="amber">Em breve</Badge>
            </div>
            <h2 className="mt-4 text-lg font-bold leading-snug text-stone-900">{s.title}</h2>
            <p className="mt-1 flex-1 text-sm text-stone-600">{s.short}</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
              Ver detalhes
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden />
            </span>
          </button>
        ))}
      </div>

      <Modal open={!!open} onClose={() => setOpenKey(null)} title={open?.title ?? ''}>
        {open && (
          <div className="-mt-2">
            <div className="flex items-center gap-3">
              <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${open.tone}`}>
                <open.icon className="h-6 w-6" aria-hidden />
              </span>
              <Badge color="amber">Em breve</Badge>
            </div>
            <h3 className="mt-4 text-xl font-bold leading-snug text-stone-900">{open.headline}</h3>
            <p className="mt-2 text-sm text-stone-600">{open.text}</p>
            <ul className="mt-4 space-y-2 text-sm text-stone-800">
              {open.points.map((p) => (
                <li key={p} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={3} aria-hidden />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
              <span className="font-semibold text-stone-800">Ideal para:</span> {open.fit}
            </p>
            <div className="mt-5 grid gap-2">
              <ContactLink href={link(`Interesse: ${open.title}`, `tenho interesse em: ${open.title}.`)} className="w-full">
                Tenho interesse
              </ContactLink>
              <Button variant="ghost" onClick={() => setOpenKey(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Como funciona */}
      <Card>
        <h2 className="font-semibold">{tr('O que acontece quando você clica', 'O que acontece quando clica')}</h2>
        <ol className="mt-3 grid gap-4 text-sm text-stone-700 sm:grid-cols-3">
          {[
            tr(
              `A conversa abre no ${channel} com a mensagem já escrita. É só enviar.`,
              `A conversa abre no ${channel} com a mensagem já escrita. Basta enviar.`,
            ),
            tr(
              'A gente responde, entende como o serviço ajudaria o seu negócio e anota o seu interesse.',
              'Respondemos, percebemos como o serviço ajudaria o seu negócio e registamos o seu interesse.',
            ),
            tr(
              'Quando o serviço ficar pronto, você é avisado antes. Demonstrar interesse não gera cobrança nem compromisso.',
              'Quando o serviço estiver pronto, é avisado primeiro. Mostrar interesse não gera cobrança nem compromisso.',
            ),
          ].map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">Precisa de outra coisa?</h2>
          <p className="text-sm text-stone-600">
            {tr(
              'Agendamento, mais unidades, um plano maior ou uma ideia sua: conte para a gente.',
              'Marcações, mais unidades, um plano maior ou uma ideia sua: fale connosco.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ContactLink href={link('Upgrade de plano', 'quero um upgrade de plano.')} variant="outline">
            Quero um upgrade
          </ContactLink>
          <ContactLink href={link('Sugestão de serviço', 'gostaria de sugerir um serviço: ')} variant="outline">
            Sugerir um serviço
          </ContactLink>
        </div>
      </Card>
    </div>
  );
}

function ContactLink({ href, variant = 'solid', className, children }: { href: string; variant?: 'solid' | 'outline'; className?: string; children: string }) {
  const styles =
    variant === 'solid'
      ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:hover:bg-emerald-500'
      : 'border border-emerald-600/30 bg-surface text-emerald-700 hover:bg-emerald-50';
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 font-semibold transition-colors ${styles} ${className ?? ''}`}
    >
      {SALES_WHATSAPP && <WhatsAppIcon className="h-5 w-5" />}
      {children}
    </a>
  );
}
