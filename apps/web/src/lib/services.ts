import { MapPin, MessageCircle, RefreshCw, Star, UtensilsCrossed } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { tr } from '@/lib/region';

export interface UpcomingService {
  key: string;
  title: string;
  /** Uma linha, para o resumo em Indicadores. */
  short: string;
  /** A promessa, em destaque no card. */
  headline: string;
  text: string;
  points: string[];
  /** Para quem faz mais sentido. */
  fit: string;
  icon: LucideIcon;
  /** Classes do quadrado do ícone. */
  tone: string;
}

/**
 * Serviços em estudo: ainda não existem. Aparecem como "Em breve" no painel, e o pedido vai para o comercial
 * do Acumulaê com o nome do serviço na mensagem. É por ela que medimos a procura antes de construir.
 */
export const UPCOMING_SERVICES: UpcomingService[] = [
  {
    key: 'catalogo',
    title: tr('Catálogo e cardápio online', 'Catálogo e menu online'),
    short: tr('Seus produtos e serviços num link com a sua marca', 'Os seus produtos e serviços numa ligação com a sua marca'),
    headline: tr('Seu cardápio ou catálogo no celular do cliente', 'O seu menu ou catálogo no telemóvel do cliente'),
    text: tr(
      'Uma página com seus produtos ou serviços, fotos e preços, com o logo e as cores que você já usa no cartão fidelidade.',
      'Uma página com os seus produtos ou serviços, fotos e preços, com o logótipo e as cores que já usa no cartão de fidelidade.',
    ),
    points: [
      'Abre pelo QR da mesa ou do balcão, sem instalar nada',
      tr('Link para a bio do Instagram e para mandar no WhatsApp', 'Ligação para a bio do Instagram e para enviar no WhatsApp'),
      tr('Você troca preços, fotos e itens em falta pelo painel', 'Muda preços, fotos e itens esgotados pelo painel'),
      tr('O cliente vê o cardápio e o cartão fidelidade no mesmo lugar', 'O cliente vê o menu e o cartão de fidelidade no mesmo sítio'),
    ],
    fit: tr(
      'Restaurantes, cafeterias, lanchonetes, salões, barbearias e lojas',
      'Restaurantes, cafetarias, snack-bares, salões, barbearias e lojas',
    ),
    icon: UtensilsCrossed,
    tone: 'bg-brand-100 text-brand-700',
  },
  {
    key: 'automacoes',
    title: 'Automações de retorno',
    short: tr('O cliente volta sem você precisar lembrar', 'O cliente volta sem ter de se lembrar'),
    headline: tr('Clientes de volta no piloto automático', 'Clientes de volta em piloto automático'),
    text: tr(
      'Você configura uma vez e o Acumulaê envia a mensagem certa na hora certa, todos os dias, sem ninguém da equipe precisar lembrar.',
      'Configura uma vez e o Acumulaê envia a mensagem certa na hora certa, todos os dias, sem ninguém da equipa ter de se lembrar.',
    ),
    points: [
      tr('Parabéns com um mimo no aniversário', 'Parabéns com uma oferta no aniversário'),
      tr('"Sentimos sua falta" para quem sumiu há 30 dias', '"Sentimos a sua falta" para quem não aparece há 30 dias'),
      tr('Aviso para quem está a 1 selo da recompensa', 'Aviso para quem está a 1 carimbo da recompensa'),
      tr('Lembrete de recompensa esperando para ser usada', 'Lembrete de recompensa à espera de ser usada'),
    ],
    fit: tr('Quem não tem tempo de montar campanha toda semana', 'Quem não tem tempo de preparar campanhas todas as semanas'),
    icon: RefreshCw,
    tone: 'bg-accent-100 text-accent-700',
  },
  {
    key: 'whatsapp',
    title: 'Campanhas pelo WhatsApp',
    short: tr('Suas promoções no WhatsApp do cliente', 'As suas promoções no WhatsApp do cliente'),
    headline: tr('Sua promoção onde o cliente realmente lê', 'A sua promoção onde o cliente realmente lê'),
    text: tr(
      'Hoje suas notificações chegam pelo app. Com este serviço, elas passam a chegar também no WhatsApp de quem aceitou receber promoções.',
      'Hoje as suas notificações chegam pela app. Com este serviço, passam a chegar também ao WhatsApp de quem aceitou receber promoções.',
    ),
    points: [
      tr('Alcança quem não ativou as notificações no celular', 'Chega a quem não ativou as notificações no telemóvel'),
      'Envio para todos ou por filtro (aniversariantes, inativos)',
      'Só para quem aceitou receber promoções',
      tr('Enviado pelo painel, do mesmo jeito que você já envia hoje', 'Enviado pelo painel, da mesma forma que já envia hoje'),
    ],
    fit: tr('Quem já usa as notificações e quer alcançar mais clientes', 'Quem já usa as notificações e quer chegar a mais clientes'),
    icon: MessageCircle,
    tone: 'bg-emerald-100 text-emerald-700',
  },
  {
    key: 'avaliacoes',
    title: 'Avaliações no Google',
    short: tr('Mais estrelas para quem procura você no Google', 'Mais estrelas para quem o procura no Google'),
    headline: 'Mais avaliações de quem já é cliente',
    text: tr(
      'Depois da visita, o cliente recebe um convite para avaliar seu estabelecimento no Google, enquanto a experiência ainda está fresca.',
      'Depois da visita, o cliente recebe um convite para avaliar o seu estabelecimento no Google, enquanto a experiência ainda está fresca.',
    ),
    points: [
      tr('Convite automático depois do selo', 'Convite automático depois do carimbo'),
      tr('Um toque leva direto à sua página no Google', 'Um toque leva diretamente à sua página no Google'),
      tr('Mais avaliações ajudam você a aparecer nas buscas da região', 'Mais avaliações ajudam-no a aparecer nas pesquisas da zona'),
      tr('Você fica sabendo quando alguém não gostou', 'Fica a saber quando alguém não gostou'),
    ],
    fit: 'Quem depende de ser encontrado no Google e no Maps',
    icon: Star,
    tone: 'bg-secondary-100 text-secondary-900',
  },
  {
    key: 'guia',
    title: tr('Guia de estabelecimentos no app', 'Guia de estabelecimentos na app'),
    short: tr('Clientes da sua cidade encontram você no app', 'Os clientes da sua localidade encontram-no na app'),
    headline: 'Seja encontrado por quem já usa o Acumulaê',
    text: tr(
      'O app vai ganhar uma tela de estabelecimentos, onde o cliente procura quem tem programa de fidelidade na cidade dele e entra no seu com um toque.',
      'A app vai ganhar um ecrã de estabelecimentos, onde o cliente procura quem tem programa de fidelidade na sua localidade e adere ao seu com um toque.',
    ),
    points: [
      tr('Busca por cidade e por segmento (pizzaria, cafeteria, barbearia…)', 'Pesquisa por localidade e por segmento (pizzaria, cafetaria, barbearia…)'),
      tr('Mostra seu logo, seu endereço e a recompensa do seu programa', 'Mostra o seu logótipo, a sua morada e a recompensa do seu programa'),
      tr('O cliente entra no programa pelo app, antes mesmo da primeira visita', 'O cliente adere ao programa pela app, ainda antes da primeira visita'),
      tr('Você decide se quer aparecer, em Perfil', 'Decide se quer aparecer, em Perfil'),
    ],
    fit: 'Quem quer clientes novos, além de fazer voltar os que já tem',
    icon: MapPin,
    tone: 'bg-sky-100 text-sky-700',
  },
];
