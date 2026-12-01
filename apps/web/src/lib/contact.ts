/** E-mail do Acumulaê para contato comercial e suporte aos estabelecimentos. */
export const CONTACT_EMAIL = 'acumulae@gmail.com';

/** Link mailto: com assunto preenchido. */
export const mailtoContact = (subject: string) => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;

/**
 * WhatsApp comercial do Acumulaê (E.164, ex.: '+5547999990000'), para onde vão os pedidos de novos serviços do painel.
 * Vem do SALES_WHATSAPP do deploy, um por instância (BR e PT), e é fixado no build (NEXT_PUBLIC_SALES_WHATSAPP).
 * Vazio = os pedidos vão por e-mail.
 */
export const SALES_WHATSAPP = (process.env.NEXT_PUBLIC_SALES_WHATSAPP ?? '').replace(/\D/g, '');

/** Link do WhatsApp para um número em E.164, com a mensagem já escrita. */
export function whatsappUrl(e164: string, text?: string) {
  const url = `https://wa.me/${e164.replace(/\D/g, '')}`;
  return text ? `${url}?text=${encodeURIComponent(text)}` : url;
}

/** Pedido de serviço ao Acumulaê: WhatsApp comercial ou, sem número configurado, e-mail com o mesmo texto. */
export function salesContactUrl(subject: string, text: string) {
  return SALES_WHATSAPP ? whatsappUrl(SALES_WHATSAPP, text) : `${mailtoContact(subject)}&body=${encodeURIComponent(text)}`;
}
