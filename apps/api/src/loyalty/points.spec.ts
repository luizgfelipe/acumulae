import { buildItems, itemTotals, pointsDiscount, pointsSummary } from './points';

const products = [
  { id: 'p', name: 'Copo pequeno', priceCents: 480, points: 3 },
  { id: 'm', name: 'Copo médio', priceCents: 750, points: 5 },
  { id: 'g', name: 'Copo grande', priceCents: 1100, points: 7 },
];
const code = (c: string) => expect.objectContaining({ response: expect.objectContaining({ code: c }) });

describe('itens da compra', () => {
  it('soma os pontos e o valor de cada produto pela quantidade', () => {
    const items = buildItems(products, [{ productId: 'p', quantity: 2 }, { productId: 'g', quantity: 1 }]);
    expect(itemTotals(items)).toEqual({ points: 13, amountCents: 2060 });
  });

  it('produto repetido soma as quantidades', () => {
    const items = buildItems(products, [{ productId: 'm', quantity: 1 }, { productId: 'm', quantity: 2 }]);
    expect(items).toEqual([{ productId: 'm', name: 'Copo médio', priceCents: 750, points: 5, quantity: 3 }]);
  });

  it('recusa produto que não é do programa e compra acima do teto', () => {
    expect(() => buildItems(products, [{ productId: 'x', quantity: 1 }])).toThrow(code('PRODUCT_NOT_FOUND') as never);
    expect(() => itemTotals([{ productId: 'c', name: 'Caro', priceCents: 1_000_001, points: 1, quantity: 1 }])).toThrow(code('AMOUNT_ABOVE_LIMIT') as never);
  });
});

describe('abatimento (1 ponto = R$ 0,10)', () => {
  it.each([
    // saldo, compra → pontos usados, desconto, a pagar
    [48, 1100, 48, 480, 620],
    [48, 300, 30, 300, 0],
    [48, 480, 48, 480, 0],
    [100, 485, 48, 480, 5],
    [1, 1000, 1, 10, 990],
    [0, 1000, 0, 0, 1000],
    [10, 5, 0, 0, 5],
  ])('saldo %i, compra %i → usa %i', (balance, purchase, points, discountCents, toPayCents) => {
    expect(pointsDiscount(balance, purchase, 10)).toEqual({ points, discountCents, toPayCents });
  });
});

describe('mínimo para começar a trocar', () => {
  const program = { kind: 'PONTOS' as const, pointValueCents: 10, minRedeemPoints: 48 };

  it('vale até o primeiro resgate', () => {
    expect(pointsSummary(program, 40, null)).toEqual({ valueCents: 10, balanceCents: 400, minPoints: 48, missing: 8 });
    expect(pointsSummary(program, 48, null)).toMatchObject({ missing: 0 });
    expect(pointsSummary(program, 5, new Date())).toMatchObject({ minPoints: null, missing: 0 });
  });

  it('sem mínimo, basta 1 ponto', () => {
    expect(pointsSummary({ ...program, minRedeemPoints: null }, 1, null)).toMatchObject({ minPoints: null, missing: 0 });
    expect(pointsSummary({ ...program, minRedeemPoints: null }, 0, null)).toMatchObject({ missing: 1 });
  });

  it('não se aplica aos outros programas', () => {
    expect(pointsSummary({ kind: 'SELO', pointValueCents: null, minRedeemPoints: null }, 5, null)).toBeNull();
  });
});
