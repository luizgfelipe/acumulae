import { CardStyle } from '@prisma/client';
import sharp, { type Sharp } from 'sharp';
import { z } from 'zod';
import { badRequest } from './errors';
import { tr } from './region';
import { DEFAULT_STAMP_ICON, MAX_STAMP_IMAGE_BYTES } from './stamps';
import type { VisualAllowance } from '../plans/plans';

/** Campos da identidade visual carregados nas listagens (sem os bytes do logo). */
export const BRANDING_SELECT = {
  primaryColor: true,
  secondaryColor: true,
  cardStyle: true,
  stampIcon: true,
  stampImageMime: true,
  logoMime: true,
  version: true,
} as const;

export const DEFAULT_PRIMARY_COLOR = '#F26419';

export const cardStyleSchema = z.nativeEnum(CardStyle);

/** Modelos de todos os planos. Os outros pedem `cardCustomization` (Profissional e acima). */
export const BASE_CARD_STYLES: readonly CardStyle[] = [CardStyle.CLASSICO, CardStyle.DEGRADE, CardStyle.MOLDURA];
export const isBaseCardStyle = (style: CardStyle) => BASE_CARD_STYLES.includes(style);

type BrandingRow = {
  primaryColor: string;
  secondaryColor: string | null;
  cardStyle: CardStyle;
  stampIcon: string;
  stampImageMime: string | null;
  version: number;
};

/**
 * Cores, modelo do cartão e selo, com os padrões. `secondaryColor` null = a principal faz os dois papéis;
 * `stampImageUrl` presente = a imagem própria substitui o ícone.
 * Com `allow` (o que o plano vigente libera), o que não é liberado deixa de aparecer — o modelo extra cai para
 * o Clássico e o selo para o ✓ — mas continua guardado e volta num upgrade. Sem `allow`, devolve o que está salvo.
 * A cor secundária e os modelos básicos valem em todos os planos.
 */
export function brandStyle(slug: string, b: BrandingRow | null | undefined, allow?: VisualAllowance) {
  const style = b?.cardStyle ?? CardStyle.CLASSICO;
  const icon = b?.stampIcon ?? DEFAULT_STAMP_ICON;
  return {
    primaryColor: b?.primaryColor ?? DEFAULT_PRIMARY_COLOR,
    secondaryColor: b?.secondaryColor ?? null,
    cardStyle: !allow || allow.cardCustomization || isBaseCardStyle(style) ? style : CardStyle.CLASSICO,
    stampIcon: !allow || allow.allowedStampIcons.includes(icon) ? icon : DEFAULT_STAMP_ICON,
    stampImageUrl:
      b?.stampImageMime && (!allow || allow.customStampImage) ? `/api/public/tenants/${slug}/stamp?v=${b.version}` : null,
  };
}

/** Tamanho máximo do logo, tanto do arquivo enviado quanto do que fica guardado. */
export const MAX_LOGO_BYTES = 200 * 1024;
/** Lado máximo do logo guardado. O navegador já reduz para isso antes de enviar; a API garante. */
export const LOGO_SIDE = 256;
/**
 * Lado máximo aceito na imagem enviada. Um arquivo de poucos KB pode declarar dezenas de milhares de pixels
 * (bomba de descompressão); acima disso a API recusa sem decodificar.
 */
export const MAX_INPUT_SIDE = 4096;

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp'] as const;
type LogoMime = (typeof ALLOWED)[number];

/** URL pública (relativa ao app) do logo, versionada para cache longo. */
export function logoUrlOf(slug: string, b: { logoMime: string | null; version: number } | null | undefined): string | null {
  return b?.logoMime ? `/api/public/tenants/${slug}/logo?v=${b.version}` : null;
}

const imageDataUrlSchema = (maxBytes: number) =>
  z
    .string()
    .max(Math.ceil((maxBytes * 4) / 3) + 100, tr('imagem grande demais', 'imagem demasiado grande'))
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/, 'envie uma imagem PNG, JPG ou WebP');

export const logoDataUrlSchema = imageDataUrlSchema(MAX_LOGO_BYTES);
export const stampImageDataUrlSchema = imageDataUrlSchema(MAX_STAMP_IMAGE_BYTES);

function sniff(buf: Buffer): LogoMime | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const invalid = () => badRequest('INVALID_IMAGE', tr('Envie uma imagem PNG, JPG ou WebP.', 'Carregue uma imagem PNG, JPG ou WebP.'));
const tooLarge = (message: string) => badRequest('IMAGE_TOO_LARGE', message);

function encode(img: Sharp, mime: LogoMime): Promise<Buffer> {
  if (mime === 'image/png') return img.png({ compressionLevel: 9 }).toBuffer();
  if (mime === 'image/jpeg') return img.jpeg({ quality: 90 }).toBuffer();
  return img.webp({ quality: 90 }).toBuffer();
}

/**
 * Valida e reprocessa a imagem de um data URL. O que fica guardado (e é servido ao público) nunca são os bytes
 * enviados: a API decodifica, reduz para caber em `side` × `side` px e grava de novo. Isso descarta metadados
 * (EXIF, GPS), bytes escondidos depois da imagem e dimensões abusivas.
 * O tipo vem da assinatura do arquivo, não do declarado. SVG não é aceito (poderia carregar script servido do mesmo domínio).
 */
export async function parseLogo(
  dataUrl: string,
  { maxBytes = MAX_LOGO_BYTES, side = LOGO_SIDE }: { maxBytes?: number; side?: number } = {},
): Promise<{ data: Uint8Array<ArrayBuffer>; mime: LogoMime }> {
  const input = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  if (!input.length) throw invalid();
  const kb = Math.round(maxBytes / 1024);
  if (input.length > maxBytes) throw tooLarge(`A imagem deve ter no máximo ${kb} KB.`);
  const mime = sniff(input);
  if (!mime) throw invalid();

  // failOn 'error': arquivo truncado ou corrompido é recusado em vez de virar uma imagem pela metade.
  const open = () => sharp(input, { limitInputPixels: MAX_INPUT_SIDE ** 2, failOn: 'error' });
  // Só o cabeçalho é lido aqui (sem o limite de pixels, para a recusa sair com a mensagem certa):
  // as dimensões são conferidas antes de decodificar qualquer pixel.
  const meta = await sharp(input, { limitInputPixels: false })
    .metadata()
    .catch(() => null);
  if (!meta?.width || !meta.height) throw invalid();
  if (meta.width > MAX_INPUT_SIDE || meta.height > MAX_INPUT_SIDE) {
    throw tooLarge(`A imagem deve ter no máximo ${MAX_INPUT_SIDE} × ${MAX_INPUT_SIDE} px.`);
  }

  // rotate() aplica a orientação do EXIF antes de o metadado ser descartado.
  const resized = () => open().rotate().resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true });
  let out: { data: Buffer; mime: LogoMime };
  try {
    out = { data: await encode(resized(), mime), mime };
    // Regravada, ficou acima do limite (PNG de foto, por exemplo): WebP mantém a transparência e ocupa bem menos.
    if (out.data.length > maxBytes) out = { data: await resized().webp({ quality: 85 }).toBuffer(), mime: 'image/webp' };
  } catch {
    throw invalid();
  }
  if (out.data.length > maxBytes) throw tooLarge(`A imagem deve ter no máximo ${kb} KB.`);
  return { data: new Uint8Array(out.data), mime: out.mime };
}
