import { HttpException } from '@nestjs/common';
import sharp from 'sharp';
import { LOGO_SIDE, MAX_INPUT_SIDE, MAX_LOGO_BYTES, logoDataUrlSchema, logoUrlOf, parseLogo } from './branding';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const dataUrl = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString('base64')}`;

/** Imagem lisa de verdade, no formato pedido. */
function image(format: 'png' | 'jpeg' | 'webp', width = 32, height = 32) {
  return sharp({ create: { width, height, channels: 3, background: '#d62828' } })
    .toFormat(format)
    .toBuffer();
}

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    return ((e as HttpException).getResponse() as { code: string }).code;
  }
  return undefined;
}

/** RN-101: logo PNG/JPG/WebP até 200 KB, conferido pela assinatura do arquivo e regravado pela API; SVG recusado. */
describe('parseLogo (RN-101)', () => {
  it.each(['png', 'jpeg', 'webp'] as const)('aceita %s e devolve uma imagem válida do mesmo tipo', async (format) => {
    const r = await parseLogo(dataUrl(`image/${format}`, await image(format)));
    expect(r.mime).toBe(`image/${format}`);
    const meta = await sharp(Buffer.from(r.data)).metadata();
    expect(meta).toMatchObject({ format, width: 32, height: 32 });
  });

  it('usa a assinatura real, não o tipo declarado', async () => {
    expect((await parseLogo(dataUrl('image/png', await image('jpeg')))).mime).toBe('image/jpeg');
  });

  it('recusa conteúdo que não é imagem', async () => {
    expect(await codeOf(parseLogo(dataUrl('image/png', Buffer.from('<svg onload=alert(1)>'))))).toBe('INVALID_IMAGE');
  });

  it('recusa arquivo que só tem a assinatura de imagem', async () => {
    const fake = Buffer.concat([PNG_SIGNATURE, Buffer.from('<script>alert(1)</script>')]);
    expect(await codeOf(parseLogo(dataUrl('image/png', fake)))).toBe('INVALID_IMAGE');
  });

  it('recusa imagem truncada', async () => {
    const png = await image('png', 200, 200);
    expect(await codeOf(parseLogo(dataUrl('image/png', png.subarray(0, png.length - 20))))).toBe('INVALID_IMAGE');
  });

  it('recusa imagem vazia', async () => {
    expect(await codeOf(parseLogo('data:image/png;base64,'))).toBe('INVALID_IMAGE');
  });

  it('recusa arquivo acima de 200 KB', async () => {
    const big = Buffer.concat([await image('png'), Buffer.alloc(MAX_LOGO_BYTES)]);
    expect(await codeOf(parseLogo(dataUrl('image/png', big)))).toBe('IMAGE_TOO_LARGE');
  });

  it('descarta bytes escondidos depois da imagem', async () => {
    const hidden = Buffer.from('<script>alert("oculto")</script>');
    const r = await parseLogo(dataUrl('image/png', Buffer.concat([await image('png'), hidden])));
    expect(Buffer.from(r.data).includes(hidden)).toBe(false);
  });

  it('descarta metadados (EXIF)', async () => {
    const withExif = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#d62828' } })
      .withExif({ IFD0: { Copyright: 'segredo', Artist: 'Maria' } })
      .jpeg()
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const r = await parseLogo(dataUrl('image/jpeg', withExif));
    expect((await sharp(Buffer.from(r.data)).metadata()).exif).toBeUndefined();
    expect(Buffer.from(r.data).includes(Buffer.from('segredo'))).toBe(false);
  });

  it('recusa arquivo pequeno com dimensões abusivas (bomba de descompressão)', async () => {
    // ~17 milhões de pixels (67 MB decodificados) num arquivo de poucos KB.
    const bomb = await sharp({ create: { width: MAX_INPUT_SIDE + 1, height: MAX_INPUT_SIDE + 1, channels: 3, background: '#d62828' } })
      .png({ compressionLevel: 9, palette: true })
      .toBuffer();
    expect(bomb.length).toBeLessThan(MAX_LOGO_BYTES / 4);
    expect(await codeOf(parseLogo(dataUrl('image/png', bomb)))).toBe('IMAGE_TOO_LARGE');
  });

  it('reduz o que passar do lado máximo, mantendo a proporção', async () => {
    const r = await parseLogo(dataUrl('image/png', await image('png', 1000, 500)));
    expect(await sharp(Buffer.from(r.data)).metadata()).toMatchObject({ width: LOGO_SIDE, height: LOGO_SIDE / 2 });
  });

  it('respeita o lado e o tamanho pedidos (imagem do selo)', async () => {
    const r = await parseLogo(dataUrl('image/png', await image('png', 400, 400)), { maxBytes: 64 * 1024, side: 128 });
    expect(await sharp(Buffer.from(r.data)).metadata()).toMatchObject({ width: 128, height: 128 });
    expect(await codeOf(parseLogo(dataUrl('image/png', Buffer.concat([await image('png'), Buffer.alloc(64 * 1024)])), { maxBytes: 64 * 1024 }))).toBe(
      'IMAGE_TOO_LARGE',
    );
  });
});

describe('logoDataUrlSchema', () => {
  it('aceita data URL PNG/JPG/WebP', async () => {
    expect(logoDataUrlSchema.safeParse(dataUrl('image/png', await image('png'))).success).toBe(true);
    expect(logoDataUrlSchema.safeParse(dataUrl('image/webp', await image('webp'))).success).toBe(true);
  });

  it.each([
    'https://exemplo.com/logo.png',
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/gif;base64,R0lGODlh',
    'data:image/png;base64,não é base64!',
  ])('recusa "%s"', (value) => {
    expect(logoDataUrlSchema.safeParse(value).success).toBe(false);
  });
});

describe('logoUrlOf', () => {
  it('versiona a URL para cache longo (RN-108)', () => {
    expect(logoUrlOf('sushi-x', { logoMime: 'image/png', version: 3 })).toBe('/api/public/tenants/sushi-x/logo?v=3');
  });

  it('sem logo devolve null', () => {
    expect(logoUrlOf('sushi-x', { logoMime: null, version: 3 })).toBeNull();
    expect(logoUrlOf('sushi-x', null)).toBeNull();
  });
});
