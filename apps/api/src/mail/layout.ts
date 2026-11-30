import { config } from '../common/config';
import { regionSettings, tr } from '../common/region';

export interface EmailContent {
  /** Título em destaque no topo do cartão. */
  title: string;
  /** "Olá, Ana!" */
  greeting: string;
  /** Parágrafos antes do botão. */
  paragraphs: string[];
  /** Ação principal (o link também vai, por extenso, no texto simples e abaixo do botão). */
  button?: { label: string; url: string };
  /** Parágrafos depois do botão, em tom secundário (validade, "se não foi você"...). */
  notes?: string[];
}

const BRAND = '#f26419';
const BG = '#fffbf1';
const TEXT = '#1c1917';
const MUTED = '#78716c';
const FONT = "-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Monta a versão em texto simples e a versão HTML (layout em tabelas, estilos inline: funciona no Gmail, Outlook e Apple Mail). */
export function renderEmail(c: EmailContent): { text: string; html: string } {
  const notes = c.notes ?? [];
  const text = [c.greeting, ...c.paragraphs, ...(c.button ? [`${c.button.label}:\n${c.button.url}`] : []), ...notes].join('\n\n');

  const p = (s: string, color = TEXT, size = 16) =>
    `<p style="margin:0 0 16px;font-family:${FONT};font-size:${size}px;line-height:1.55;color:${color}">${esc(s)}</p>`;
  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px"><tr>
<td style="border-radius:10px;background:${BRAND}">
<a href="${esc(c.button.url)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px">${esc(c.button.label)}</a>
</td></tr></table>
<p style="margin:0 0 20px;font-family:${FONT};font-size:13px;line-height:1.5;color:${MUTED}">Se o botão não funcionar, copie e cole este link no navegador:<br><a href="${esc(c.button.url)}" style="color:${BRAND};word-break:break-all">${esc(c.button.url)}</a></p>`
    : '';
  const domain = regionSettings().domain;
  const footer = tr(
    'Este e-mail foi enviado automaticamente pelo Acumulaê. Não é preciso responder.',
    'Este e-mail foi enviado automaticamente pelo Acumulaê. Não é necessário responder.',
  );

  const html = `<!doctype html>
<html lang="${regionSettings().locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.title)}</title></head>
<body style="margin:0;padding:0;background:${BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(c.paragraphs[0] ?? c.title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BG}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td style="padding:0 4px 20px">
<a href="${esc(config.publicUrl)}" target="_blank" style="text-decoration:none">
<img src="${esc(config.publicUrl)}/brand/marca.png" width="45" height="32" alt="" style="vertical-align:middle;border:0">
<span style="vertical-align:middle;margin-left:8px;font-family:${FONT};font-size:20px;font-weight:700;color:${TEXT}">Acumulaê</span>
</a></td></tr>
<tr><td style="background:#ffffff;border-radius:16px;border:1px solid #f5e9d0;border-top:4px solid ${BRAND};padding:32px 28px">
<h1 style="margin:0 0 20px;font-family:${FONT};font-size:22px;line-height:1.3;color:${TEXT}">${esc(c.title)}</h1>
${p(c.greeting)}
${c.paragraphs.map((s) => p(s)).join('\n')}
${button}
${notes.map((s) => p(s, MUTED, 14)).join('\n')}
</td></tr>
<tr><td style="padding:20px 4px 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED}">
${esc(footer)}<br><a href="${esc(config.publicUrl)}" style="color:${MUTED}">${esc(domain)}</a>
</td></tr>
</table></td></tr></table>
</body></html>`;
  return { text, html };
}

/** "Ana Souza" → "Olá, Ana!" */
export function greet(name: string | null | undefined) {
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Olá, ${first}!` : 'Olá!';
}
