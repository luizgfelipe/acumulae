'use client';

import { Check, Sparkles } from 'lucide-react';
import { usePanel } from '@/components/panel-context';
import { Badge, Card } from '@/components/ui';
import { WhatsAppIcon } from '@/components/whatsapp-icon';
import { SALES_WHATSAPP, salesContactUrl } from '@/lib/contact';
import { tr } from '@/lib/region';
import { UPCOMING_SERVICES } from '@/lib/services';

export default function ServicesPage() {
  const tenantName = usePanel().me.context?.tenantName ?? '';
  const from = tenantName ? `Sou do ${tenantName}` : 'Uso o Acumulaê';
  const link = (subject: string, wish: string) => salesContactUrl(subject, `Olá! ${from} e ${wish}`);
  const channel = SALES_WHATSAPP ? 'WhatsApp' : 'e-mail';

  return (
    <div className="space-y-6">
      {/* Abertura */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 to-brand-800 p-6 text-white shadow-sm sm:p-8">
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
              <a
                href={`#${s.key}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-sm font-medium transition-colors hover:bg-white/25"
              >
                <s.icon className="h-4 w-4" aria-hidden />
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </section>

      {/* Serviços */}
      <div className="grid gap-4 xl:grid-cols-2">
        {UPCOMING_SERVICES.map((s) => (
          <Card key={s.key} className="flex flex-col p-0 xl:last:odd:col-span-2">
            <div id={s.key} className="flex flex-1 scroll-mt-20 flex-col p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${s.tone}`}>
                  <s.icon className="h-6 w-6" aria-hidden />
                </span>
                <Badge color="amber">Em breve</Badge>
              </div>
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-stone-500">{s.title}</p>
              <h2 className="mt-1 text-xl font-bold leading-snug text-stone-900">{s.headline}</h2>
              <p className="mt-2 text-sm text-stone-600">{s.text}</p>
              <ul className="mt-4 space-y-2 text-sm text-stone-800">
                {s.points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={3} aria-hidden />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
                <span className="font-semibold text-stone-800">Ideal para:</span> {s.fit}
              </p>
            </div>
            <div className="border-t border-stone-100 p-4 sm:px-6">
              <ContactLink href={link(`Interesse: ${s.title}`, `tenho interesse em: ${s.title}.`)} className="w-full">
                Tenho interesse
              </ContactLink>
            </div>
          </Card>
        ))}
      </div>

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
      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
      : 'border border-emerald-600/30 bg-white text-emerald-700 hover:bg-emerald-50';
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
