import { greet, renderEmail } from './layout';

describe('renderEmail', () => {
  const content = {
    title: 'Redefinir sua senha',
    greeting: greet('Ana <b>Souza</b>'),
    paragraphs: ['Recebemos um pedido.'],
    button: { label: 'Criar nova senha', url: 'https://acumulae.com.br/redefinir-senha?token=abc&x=1' },
    notes: ['Se não foi você, ignore.'],
  };

  it('texto simples traz saudação, parágrafos, link por extenso e notas', () => {
    const { text } = renderEmail(content);
    expect(text).toBe(
      'Olá, Ana!\n\nRecebemos um pedido.\n\nCriar nova senha:\nhttps://acumulae.com.br/redefinir-senha?token=abc&x=1\n\nSe não foi você, ignore.',
    );
  });

  it('HTML escapa o conteúdo e leva o botão e o link de reserva', () => {
    const { html } = renderEmail({ ...content, paragraphs: ['<script>x</script>'] });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('href="https://acumulae.com.br/redefinir-senha?token=abc&amp;x=1"');
    expect(html.match(/redefinir-senha\?token=abc/g)).toHaveLength(3);
    expect(html).toContain('Criar nova senha');
  });

  it('sem nome, cumprimenta sem vírgula', () => {
    expect(greet(null)).toBe('Olá!');
    expect(greet('  ')).toBe('Olá!');
  });
});
