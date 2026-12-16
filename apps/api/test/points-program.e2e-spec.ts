/**
 * Programa por pontos: produtos cadastrados dão pontos, e cada ponto abate um valor fixo da compra.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { LoyaltyService } from '../src/loyalty/loyalty.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { attendantAgent, createApp, createTenant, customerAgent, managerAgent, personalQr, resetDb, resolveQr } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => {
  app = await createApp();
  prisma = app.get(PrismaService);
  await resetDb(app);
});

afterAll(async () => {
  await app.close();
});

/** 1 ponto = R$ 0,10; mínimo de 48 pontos por uso. O painel não envia meta nem recompensa. */
const pointsProgram = {
  name: 'Clube do Sorvete',
  kind: 'PONTOS',
  pointValueCents: 10,
  minRedeemPoints: 48,
  migrationEnabled: true,
  migrationMaxPoints: 100,
  redeemWeekdays: [],
};

async function setup(program: Record<string, unknown> = {}) {
  const t = await createTenant(app);
  const pos = await managerAgent(app, t.managerInviteUrl);
  const url = `/api/admin/programs/${t.programId}`;
  await pos.put(url).send({ ...pointsProgram, ...program }).expect(200);
  for (const p of [
    { name: 'Copo pequeno', priceCents: 480, points: 3 },
    { name: 'Copo médio', priceCents: 750, points: 5 },
    { name: 'Copo grande', priceCents: 1100, points: 7 },
  ]) {
    await pos.post(`${url}/products`).send(p).expect(201);
  }
  const products = (await pos.get(`${url}/products`).expect(200)).body as { id: string; name: string }[];
  const [small, medium, large] = products.map((p) => p.id);
  const c = await customerAgent(app);
  const customerRef = (await resolveQr(pos, await personalQr(c.agent))).customerRef;
  const send = (path: string, body: object, key: string = randomUUID()) =>
    pos.post(`/api/pos/${path}`).set('Idempotency-Key', key).send({ customerRef, programId: t.programId, ...body });
  const buy = (items: { productId: string; quantity: number }[], key?: string) => send('credits', { items }, key);
  const use = (purchaseCents: number, extra: object = {}, key?: string) => send('points/redemptions', { purchaseCents, ...extra }, key);
  const migrate = (points: number, key?: string) => send('points/migrations', { points }, key);
  const reverse = (entryId: string) => pos.post(`/api/admin/ledger/${entryId}/reverse`).send({ reason: 'Teste' });
  const membership = () => prisma.membership.findFirstOrThrow({ where: { tenantId: t.tenantId, customerId: c.id } });
  const reconcile = async () => (await app.get(LoyaltyService).reconcile({ tenantId: t.tenantId })).mismatches;
  return { t, pos, url, c, customerRef, small, medium, large, buy, use, migrate, reverse, membership, reconcile };
}

describe('Programa por pontos: acúmulo', () => {
  it('soma os pontos de cada produto pela quantidade', async () => {
    const { small, large, buy, membership, reconcile } = await setup();
    const r = await buy([{ productId: small, quantity: 2 }, { productId: large, quantity: 1 }]).expect(201);
    expect(r.body).toMatchObject({ stamps: 13, amountCents: 2060, rewardsUnlocked: 0 });
    expect(r.body.card).toMatchObject({ kind: 'PONTOS', balance: 13, points: { valueCents: 10, balanceCents: 130, minPoints: 48, missing: 35 } });
    expect(await membership()).toMatchObject({ cachedBalance: 13, cachedRewardsAvailable: 0 });
    expect(await reconcile()).toEqual([]);
  });

  it('o caixa recebe os produtos ao identificar o cliente', async () => {
    const { pos, c, small, url } = await setup();
    await pos.put(`${url}/products/${small}`).send({ name: 'Copo pequeno', priceCents: 480, points: 3, active: false }).expect(200);
    const view = await resolveQr(pos, await personalQr(c.agent));
    expect((view.programs[0] as unknown as { products: { name: string }[] }).products.map((p) => p.name)).toEqual(['Copo médio', 'Copo grande']);
  });

  it('recusa compra sem produtos, produto desativado e produto de outro programa', async () => {
    const a = await setup();
    const b = await setup();
    expect((await a.pos.post('/api/pos/credits').set('Idempotency-Key', randomUUID()).send({ customerRef: a.customerRef, quantity: 50 }).expect(400)).body.code).toBe('ITEMS_REQUIRED');
    expect((await a.buy([{ productId: b.small, quantity: 1 }]).expect(400)).body.code).toBe('PRODUCT_NOT_FOUND');
    await a.pos.put(`${a.url}/products/${a.small}`).send({ name: 'X', priceCents: 480, points: 3, active: false }).expect(200);
    expect((await a.buy([{ productId: a.small, quantity: 1 }]).expect(400)).body.code).toBe('PRODUCT_NOT_FOUND');
  });

  it('a mesma chave não lança duas vezes, e mudar o produto não altera o histórico', async () => {
    const { pos, url, c, small, buy, membership } = await setup();
    const key = randomUUID();
    await buy([{ productId: small, quantity: 1 }], key).expect(201);
    expect((await buy([{ productId: small, quantity: 1 }], key).expect(201)).body.replay).toBe(true);
    await pos.delete(`${url}/products/${small}`).expect(200);
    const m = await membership();
    expect(m.cachedBalance).toBe(3);
    const detail = await c.agent.get(`/api/me/memberships/${m.id}`).expect(200);
    expect(detail.body.history[0]).toMatchObject({ type: 'CREDITO', quantity: 3, items: [{ name: 'Copo pequeno', points: 3, quantity: 1 }] });
    expect(detail.body.products).toHaveLength(2);
  });
});

describe('Programa por pontos: resgate', () => {
  it('abate parte da compra quando os pontos não cobrem tudo, e a compra não dá pontos', async () => {
    const { migrate, use, membership, reconcile } = await setup();
    await migrate(48).expect(201);
    const r = await use(1100, { points: 48 }).expect(201);
    expect(r.body).toMatchObject({ pointsUsed: 48, discountCents: 480, toPayCents: 620 });
    expect(await membership()).toMatchObject({ cachedBalance: 0 });
    expect(await reconcile()).toEqual([]);
  });

  it('usa só os pontos que cabem na compra', async () => {
    const { migrate, use, membership } = await setup({ minRedeemPoints: null });
    await migrate(48).expect(201);
    expect((await use(300).expect(201)).body).toMatchObject({ pointsUsed: 30, toPayCents: 0 });
    expect(await membership()).toMatchObject({ cachedBalance: 18 });
  });

  it('o mínimo é de pontos usados em cada compra, sempre', async () => {
    const { migrate, use, reverse, small, buy, membership, reconcile } = await setup();
    await migrate(47).expect(201);
    expect((await use(1000).expect(409)).body.code).toBe('BELOW_MIN_POINTS');
    await buy([{ productId: small, quantity: 1 }]).expect(201); // 50 pontos
    const first = await use(480).expect(201); // sobram 2
    expect((await use(20).expect(409)).body.code).toBe('BELOW_MIN_POINTS'); // já usou antes, e o mínimo continua
    await reverse(first.body.entryId).expect(200); // 50 de volta
    expect((await use(1100, { points: 10 }).expect(409)).body.code).toBe('BELOW_MIN_POINTS');
    expect((await use(1100, { points: 47 }).expect(409)).body.code).toBe('BELOW_MIN_POINTS');
    expect((await use(479).expect(400)).body.code).toBe('PURCHASE_TOO_SMALL'); // só cabem 47 pontos
    await use(480).expect(201); // exatamente 48
    expect(await membership()).toMatchObject({ cachedBalance: 2 });
    expect(await reconcile()).toEqual([]);
  });

  it('o cliente escolhe quantos pontos usar', async () => {
    const { migrate, use, membership, reconcile } = await setup({ minRedeemPoints: null });
    await migrate(60).expect(201);
    expect((await use(1100, { points: 10 }).expect(201)).body).toMatchObject({ pointsUsed: 10, discountCents: 100, toPayCents: 1000 });
    expect((await use(300, { points: 31 }).expect(400)).body.code).toBe('POINTS_ABOVE_PURCHASE');
    expect((await use(1100, { points: 51 }).expect(409)).body.code).toBe('POINTS_CHANGED');
    expect(await membership()).toMatchObject({ cachedBalance: 50 });
    expect(await reconcile()).toEqual([]);
  });

  it('sem mínimo configurado, resgata a partir de 1 ponto', async () => {
    const { migrate, use } = await setup({ minRedeemPoints: null });
    await migrate(1).expect(201);
    expect((await use(500).expect(201)).body).toMatchObject({ pointsUsed: 1, toPayCents: 490 });
    expect((await use(500).expect(409)).body.code).toBe('NO_POINTS');
  });

  it('a mesma chave não abate duas vezes', async () => {
    const { migrate, use, membership } = await setup();
    await migrate(60).expect(201);
    const key = randomUUID();
    await use(500, {}, key).expect(201);
    expect((await use(500, {}, key).expect(201)).body).toMatchObject({ replay: true, pointsUsed: 50, toPayCents: 0 });
    expect(await membership()).toMatchObject({ cachedBalance: 10 });
  });

  it('dois resgates ao mesmo tempo não gastam os mesmos pontos', async () => {
    const { migrate, use, membership } = await setup({ minRedeemPoints: null });
    await migrate(50).expect(201);
    const rs = await Promise.all([use(500, { points: 50 }), use(500, { points: 50 })]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await membership()).toMatchObject({ cachedBalance: 0 });
  });

  it('com o programa desativado, o saldo ainda pode ser usado', async () => {
    const { pos, url, c, migrate, use, small, buy } = await setup();
    await migrate(50).expect(201);
    await pos.post(`${url}/deactivate`).expect(200);
    expect((await resolveQr(pos, await personalQr(c.agent))).programs).toHaveLength(1);
    await buy([{ productId: small, quantity: 1 }]).expect(409);
    await use(500).expect(201);
  });

  it('conta como visita e como resgate no painel', async () => {
    const { pos, migrate, use } = await setup();
    await migrate(48).expect(201);
    await use(1000).expect(201);
    const d = await pos.get('/api/admin/dashboard').expect(200);
    // A migração não é visita nem pontos ganhos em compra.
    expect(d.body).toMatchObject({ visitsThisMonth: 1, rewardsRedeemedThisMonth: 1, stampsThisMonth: 0, unitLabelPlural: 'pontos' });
  });
});

describe('Programa por pontos: cartão antigo', () => {
  it('uma vez por cliente, até o máximo, com o atendente registrado, e pode ser refeito após estorno', async () => {
    const { pos, t, c, migrate, reverse } = await setup();
    expect((await migrate(101).expect(400)).body.code).toBe('POINTS_ABOVE_LIMIT');
    const r = await migrate(40).expect(201);
    expect((await migrate(10).expect(409)).body.code).toBe('ALREADY_MIGRATED');
    const view = await resolveQr(pos, await personalQr(c.agent));
    expect(view.programs[0]).toMatchObject({ balance: 40, migration: null });
    const entry = await prisma.ledgerEntry.findUniqueOrThrow({ where: { id: r.body.entryId } });
    expect(entry.staffUserId).not.toBeNull();
    await reverse(r.body.entryId).expect(200);
    await migrate(30).expect(201);
    expect(await prisma.ledgerEntry.count({ where: { tenantId: t.tenantId, type: 'ESTORNO_MIGRACAO' } })).toBe(1);
  });

  it('desligada pelo gestor, é recusada', async () => {
    const { migrate } = await setup({ migrationEnabled: false });
    expect((await migrate(10).expect(409)).body.code).toBe('MIGRATION_DISABLED');
  });
});

describe('Programa por pontos: estorno de compra', () => {
  it('tira os pontos da compra; se já foram usados, pede o estorno do resgate antes', async () => {
    const { small, buy, use, reverse, membership, reconcile } = await setup({ minRedeemPoints: null });
    const a = await buy([{ productId: small, quantity: 2 }]).expect(201);
    const r = await use(50).expect(201); // usa 5 dos 6
    expect((await reverse(a.body.entryId).expect(409)).body.code).toBe('POINTS_ALREADY_USED');
    await reverse(r.body.entryId).expect(200);
    await reverse(a.body.entryId).expect(200);
    expect(await membership()).toMatchObject({ cachedBalance: 0 });
    expect(await reconcile()).toEqual([]);
  });
});

describe('Programa por pontos: QR temporário', () => {
  it('leva os produtos, com os pontos de quando foi gerado', async () => {
    const { pos, t, c, url, small, membership } = await setup();
    const created = await pos.post('/api/pos/checkout-tokens').send({ programId: t.programId, items: [{ productId: small, quantity: 2 }] }).expect(201);
    expect(created.body).toMatchObject({ quantity: 6, amountCents: 960 });
    await pos.put(`${url}/products/${small}`).send({ name: 'Copo pequeno', priceCents: 480, points: 99 }).expect(200);
    const token = (created.body.url as string).split('/').pop();
    const claim = await c.agent.post(`/api/c/${token}/claim`).expect(200);
    expect(claim.body).toMatchObject({ stamps: 6, card: { balance: 6 } });
    expect(await membership()).toMatchObject({ cachedBalance: 6 });
  });
});

describe('Programa por pontos: cadastro', () => {
  it('exige o valor do ponto e o máximo da migração ligada', async () => {
    const t = await createTenant(app);
    const pos = await managerAgent(app, t.managerInviteUrl);
    const put = (over: object) => pos.put(`/api/admin/programs/${t.programId}`).send({ ...pointsProgram, ...over });
    await put({ pointValueCents: null }).expect(400);
    await put({ migrationMaxPoints: null }).expect(400);
    await put({}).expect(200);
  });

  it('com clientes, o valor do ponto pode mudar: vale para o saldo, e o resgate já feito não muda', async () => {
    const noMin = { ...pointsProgram, minRedeemPoints: null };
    const { pos, url, c, migrate, use, reverse, membership, reconcile } = await setup(noMin);
    await migrate(100).expect(201);
    const before = await use(1100, { points: 10, pointValueCents: 10 }).expect(201);
    await pos.put(url).send({ ...noMin, pointValueCents: 20 }).expect(200);
    const detail = await c.agent.get(`/api/me/memberships/${(await membership()).id}`).expect(200);
    expect(detail.body.points).toMatchObject({ valueCents: 20, balanceCents: 1800 });
    expect(detail.body.history[0]).toMatchObject({ type: 'RESGATE', quantity: -10, discountCents: 100 });
    // O caixa ainda mostrava o valor antigo: recusa em vez de cobrar diferente do que está na tela.
    expect((await use(1100, { points: 10, pointValueCents: 10 }).expect(409)).body.code).toBe('POINTS_CHANGED');
    expect((await use(1100, { points: 10, pointValueCents: 20 }).expect(201)).body).toMatchObject({ discountCents: 200, toPayCents: 900 });
    await reverse(before.body.entryId).expect(200);
    expect(await membership()).toMatchObject({ cachedBalance: 90 });
    expect(await reconcile()).toEqual([]);
  });

  it('com clientes, o mínimo e a migração podem mudar, mas o tipo não', async () => {
    const { pos, url, migrate } = await setup();
    await migrate(10).expect(201);
    await pos.put(url).send({ ...pointsProgram, minRedeemPoints: 10, migrationEnabled: false }).expect(200);
    const toStamps = { name: 'Selos', kind: 'SELO', goal: 10, rewardDescription: '1 grátis', unitLabel: 'selo', unitLabelPlural: null, maxPerEntry: 20, carryOverExcess: true, redeemWeekdays: [] };
    expect((await pos.put(url).send(toStamps).expect(409)).body.code).toBe('PROGRAM_VALUE_LOCKED');
  });

  it('só o gestor cadastra produtos, e só do próprio estabelecimento', async () => {
    const a = await setup();
    const b = await setup();
    const attendant = await attendantAgent(app, a.pos, [a.t.storeId]);
    await attendant.agent.post(`${a.url}/products`).send({ name: 'X', priceCents: 100, points: 1 }).expect(403);
    await b.pos.post(`${a.url}/products`).send({ name: 'X', priceCents: 100, points: 1 }).expect(404);
    await b.pos.put(`${b.url}/products/${a.small}`).send({ name: 'X', priceCents: 100, points: 1 }).expect(404);
  });

  it('criar devolve o id, e produtos não existem em programa por selo', async () => {
    const t = await createTenant(app, { program: null });
    const pos = await managerAgent(app, t.managerInviteUrl);
    const r = await pos.post('/api/admin/programs').send(pointsProgram).expect(201);
    expect(r.body.items[0]).toMatchObject({ id: r.body.createdId, kind: 'PONTOS', pointValueCents: 10, minRedeemPoints: 48 });
    await pos.delete(`/api/admin/programs/${r.body.createdId}`).expect(200);
    const other = await createTenant(app);
    const pos2 = await managerAgent(app, other.managerInviteUrl);
    await pos2.post(`/api/admin/programs/${other.programId}/products`).send({ name: 'X', priceCents: 100, points: 1 }).expect(409);
  });
});
