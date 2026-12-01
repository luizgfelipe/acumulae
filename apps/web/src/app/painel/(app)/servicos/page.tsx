'use client';

import { MessageCircle, RefreshCw, Star } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { usePanel } from '@/components/panel-context';
import { Badge, Card } from '@/components/ui';
import { WhatsAppIcon } from '@/components/whatsapp-icon';
import { SALES_WHATSAPP, salesContactUrl } from '@/lib/contact';
import { tr } from '@/lib/region';

/**
 * Serviços em estudo: ainda não existem. O pedido vai para o comercial do Acumulaê com o nome do serviço
 * na mensagem, e é por ela que medimos a procura antes de construir.
 */
const SERVICES: Array<{ key: string; title: string; text: string; examples: string[]; icon: LucideIcon }> = [
  {
    key: 'automacoes',
    title: 'Automações de retorno',
    text: tr(
      'O Acumulaê chama seus clientes de volta sozinho, sem você precisar lembrar de enviar.',
      'O Acumulaê chama os seus clientes de volta sozinho, sem ter de se lembrar de enviar.',
    ),
    examples: [
      tr('Parabéns e um mimo no aniversário', 'Parabéns e uma oferta no aniversário'),
      tr('"Sentimos sua falta" para quem sumiu há 30 dias', '"Sentimos a sua falta" para quem não aparece há 30 dias'),
      tr('Aviso para quem está a 1 selo da recompensa', 'Aviso para quem está a 1 carimbo da recompensa'),
    ],
    icon: RefreshCw,
  },
  {
    key: 'whatsapp',
    title: 'Campanhas pelo WhatsApp',
    text: tr(
      'Suas promoções chegam no WhatsApp do cliente, e não só para quem instalou o app.',
      'As suas promoções chegam ao WhatsApp do cliente, e não só a quem instalou a app.',
    ),
    examples: [
      'Envio para todos ou por filtro (aniversariantes, inativos)',
      'Só para quem aceitou receber promoções',
      tr('Chega em quem não ativou as notificações no celular', 'Chega a quem não ativou as notificações no telemóvel'),
    ],
    icon: MessageCircle,
  },
  {
    key: 'avaliacoes',
    title: 'Avaliações no Google',
    text: tr(
      'Depois da visita, o cliente é convidado a avaliar seu estabelecimento no Google.',
      'Depois da visita, o cliente é convidado a avaliar o seu estabelecimento no Google.',
    ),
    examples: [
      tr('Convite automático depois do selo', 'Convite automático depois do carimbo'),
      tr('Mais avaliações, mais gente encontrando você no Google', 'Mais avaliações, mais pessoas a encontrá-lo no Google'),
      tr('Você fica sabendo quando alguém não gostou', 'Fica a saber quando alguém não gostou'),
    ],
    icon: Star,
  },
];

export default function ServicesPage() {
  const tenantName = usePanel().me.context?.tenantName ?? '';
  const from = tenantName ? `Sou do ${tenantName}` : 'Uso o Acumulaê';
  const link = (subject: string, wish: string) => salesContactUrl(subject, `Olá! ${from} e ${wish}`);
  const channel = SALES_WHATSAPP ? 'WhatsApp' : 'e-mail';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Novos serviços</h1>
        <p className="max-w-2xl text-stone-600">
          {tr(
            `Estamos decidindo o que construir primeiro. Diga o que interessa ao seu negócio: a conversa abre no ${channel}, e os mais pedidos saem antes.`,
            `Estamos a decidir o que construir primeiro. Diga o que interessa ao seu negócio: a conversa abre no ${channel}, e os mais pedidos saem primeiro.`,
          )}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {SERVICES.map((s) => (
          <Card key={s.key} className="flex flex-col">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700">
                <s.icon className="h-5 w-5" aria-hidden />
              </span>
              <Badge color="amber">Em breve</Badge>
            </div>
            <h2 className="font-semibold">{s.title}</h2>
            <p className="mt-1 text-sm text-stone-600">{s.text}</p>
            <ul className="mt-3 mb-5 list-disc space-y-1 pl-5 text-sm text-stone-700">
              {s.examples.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
            <ContactLink href={link(`Interesse: ${s.title}`, `tenho interesse em: ${s.title}.`)} className="mt-auto">
              Tenho interesse
            </ContactLink>
          </Card>
        ))}
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">Precisa de outra coisa?</h2>
          <p className="text-sm text-stone-600">
            {tr(
              'Cardápio online, agendamento, mais unidades ou um plano maior: conte para a gente.',
              'Menu online, marcações, mais unidades ou um plano maior: fale connosco.',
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
