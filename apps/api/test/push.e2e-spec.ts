/**
 * Notificações no celular (Web Push): o cliente ativa no aparelho e cada notificação do sino vai
 * também para o celular. O serviço de push do navegador é simulado (PushService.sender).
 */
import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import webpush from 'web-push';
import { PushPayload, PushService, isAllowedPushEndpoint } from '../src/notifications/push.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PLATFORM_KEY, createApp, createTenant, credit, customerAgent, managerAgent, personalQr, resetDb, resolveQr } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
let push: PushService;
let sent: Array<{ endpoint: string; payload: PushPayload }>;
/** Status de erro devolvido pelo serviço de push para um endpoint (-1 = erro de rede, sem status). */
let failWith: Record<string, number>;
/** Cabeçalhos que acompanham o erro. */
let failHeaders: Record<string, string>;

const vapid = webpush.generateVAPIDKeys();
let seq = 0;
const endpoint = () => `https://fcm.googleapis.com/fcm/send/teste-${Date.now()}-${seq++}`;
const subscription = (url = endpoint()) => ({ endpoint: url, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } });

beforeAll(async () => {
  app = await createApp();
  prisma = app.get(PrismaService);
  push = app.get(PushService);
  push.sender = async (target, payload) => {
    const status = failWith[target.endpoint];
    if (status === -1) throw new Error('Socket timeout');
    if (status) throw Object.assign(new Error('falhou'), { statusCode: status, headers: failHeaders });
    sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
  };
  await resetDb(app);
});

beforeEach(() => {
  process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
  process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
  sent = [];
  failWith = {};
  failHeaders = {};
});

afterAll(async () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  await app.close();
});

async function scenario() {
  const t = await createTenant(app);
  const pos = await managerAgent(app, t.managerInviteUrl);
  const c = await customerAgent(app);
  const ref = (await resolveQr(pos, await personalQr(c.agent))).customerRef;
  return { t, pos, c, ref };
}

describe('endereço do serviço de push', () => {
  it.each([
    ['https://fcm.googleapis.com/fcm/send/abc', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/abc', true],
    ['https://web.push.apple.com/abc', true],
    ['https://wns2-bn3p.notify.windows.com/w/?token=abc', true],
    ['http://fcm.googleapis.com/fcm/send/abc', false],
    ['https://fcm.googleapis.com:8443/abc', false],
    ['https://fcm.googleapis.com.evil.com/abc', false],
    ['https://evilfcm.googleapis.com.br/abc', false],
    ['https://localhost/abc', false],
    ['https://169.254.169.254/latest', false],
    ['não é url', false],
  ])('%s → %s', (url, ok) => {
    expect(isAllowedPushEndpoint(url)).toBe(ok);
  });
});

describe('ativar no aparelho', () => {
  it('devolve a chave pública só quando o push está configurado', async () => {
    const c = await customerAgent(app);
    expect((await c.agent.get('/api/me/push/config').expect(200)).body).toEqual({ publicKey: vapid.publicKey });
    delete process.env.VAPID_PUBLIC_KEY;
    expect((await c.agent.get('/api/me/push/config').expect(200)).body).toEqual({ publicKey: null });
  });

  it('exige login e recusa endereço fora dos serviços de push', async () => {
    const c = await customerAgent(app);
    await request(app.getHttpServer()).post('/api/me/push/subscriptions').send(subscription()).expect(401);
    await c.agent.post('/api/me/push/subscriptions').send(subscription('https://intranet.local/hook')).expect(400);
    await c.agent.post('/api/me/push/subscriptions').send({ endpoint: endpoint(), keys: { p256dh: 'x y', auth: 'z' } }).expect(400);
  });

  it('o aparelho passa para quem logou por último; cada um só desativa o próprio', async () => {
    const a = await customerAgent(app);
    const b = await customerAgent(app);
    const sub = subscription();
    await a.agent.post('/api/me/push/subscriptions').send(sub).expect(200);
    await a.agent.post('/api/me/push/subscriptions').send(sub).expect(200); // repetir não duplica
    await b.agent.post('/api/me/push/subscriptions').send(sub).expect(200);
    const rows = await prisma.pushSubscription.findMany({ where: { endpoint: sub.endpoint } });
    expect(rows).toHaveLength(1);
    const bId = rows[0].customerId;

    await a.agent.post('/api/me/push/unsubscribe').send({ endpoint: sub.endpoint }).expect(200);
    expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint, customerId: bId } })).toBe(1);
    await b.agent.post('/api/me/push/unsubscribe').send({ endpoint: sub.endpoint }).expect(200);
    expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(0);
  });
});

describe('envio', () => {
  it('cada notificação vai uma vez para os aparelhos do cliente, abrindo o cartão', async () => {
    const { t, pos, c, ref } = await scenario();
    const phone = subscription();
    const laptop = subscription();
    await c.agent.post('/api/me/push/subscriptions').send(phone).expect(200);
    await c.agent.post('/api/me/push/subscriptions').send(laptop).expect(200);

    await credit(pos, ref, 2).expect(201);
    await push.dispatch();
    expect(sent.map((s) => s.endpoint).sort()).toEqual([phone.endpoint, laptop.endpoint].sort());
    const n = (await c.agent.get('/api/me/notifications').expect(200)).body.items[0];
    expect(sent[0].payload).toEqual({
      id: n.id,
      title: `+2 rodízios no Tenant ${t.slug}`,
      body: n.body,
      url: `/cartao/${n.membershipId}`,
      icon: '/icons/icon-192.png',
    });

    sent = [];
    await push.dispatch();
    expect(sent).toEqual([]); // não envia de novo
  });

  it('quem não ativou só vê no app; quem ativa agora não recebe as antigas', async () => {
    const { pos, c, ref } = await scenario();
    await credit(pos, ref, 1).expect(201);
    await push.dispatch();
    expect(sent).toEqual([]);

    await c.agent.post('/api/me/push/subscriptions').send(subscription()).expect(200);
    await push.dispatch();
    expect(sent).toEqual([]);

    await credit(pos, ref, 1).expect(201);
    await push.dispatch();
    expect(sent).toHaveLength(1);
    expect((await c.agent.get('/api/me/notifications/unread-count')).body.unread).toBe(2);
  });

  it('sem chaves VAPID nada é enviado', async () => {
    const { pos, c, ref } = await scenario();
    await c.agent.post('/api/me/push/subscriptions').send(subscription()).expect(200);
    delete process.env.VAPID_PRIVATE_KEY;
    await credit(pos, ref, 1).expect(201);
    expect(await push.dispatch()).toBe(0);
    expect(sent).toEqual([]);
  });

  it('aparelho desativado no serviço de push (410) é removido; outros erros mantêm', async () => {
    const { pos, c, ref } = await scenario();
    const gone = subscription();
    const flaky = subscription();
    await c.agent.post('/api/me/push/subscriptions').send(gone).expect(200);
    await c.agent.post('/api/me/push/subscriptions').send(flaky).expect(200);
    failWith = { [gone.endpoint]: 410, [flaky.endpoint]: 500 };

    await credit(pos, ref, 1).expect(201);
    await push.dispatch();
    expect(await prisma.pushSubscription.count({ where: { endpoint: gone.endpoint } })).toBe(0);
    expect(await prisma.pushSubscription.count({ where: { endpoint: flaky.endpoint } })).toBe(1);
  });

  it('aviso do estabelecimento chega no celular de quem aceitou promoções', async () => {
    const { pos, c, ref } = await scenario();
    await credit(pos, ref, 1).expect(201); // cria o cartão
    const cards = await c.agent.get('/api/me/memberships').expect(200);
    await c.agent.patch(`/api/me/memberships/${cards.body[0].membershipId}/consent`).send({ marketingConsent: true }).expect(200);
    const sub = subscription();
    await c.agent.post('/api/me/push/subscriptions').send(sub).expect(200);

    await pos.post('/api/admin/announcements').set('Idempotency-Key', randomUUID()).send({ title: 'Rodízio em dobro', body: 'Só nesta terça!' }).expect(201);
    await push.dispatch();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ endpoint: sub.endpoint, payload: { title: 'Rodízio em dobro', body: 'Só nesta terça!' } });
  });

  it('excluir a conta remove os aparelhos', async () => {
    const c = await customerAgent(app);
    const sub = subscription();
    await c.agent.post('/api/me/push/subscriptions').send(sub).expect(200);
    await c.agent.delete('/api/me').send({ password: c.password, confirm: 'EXCLUIR' }).expect(200);
    expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(0);
  });
});

describe('fila de envio', () => {
  /** Partes internas da rodada, para simular uma queda entre a reserva e o envio. */
  const queue = () => push as unknown as { expand(): Promise<number>; claim(concurrency: number): Promise<unknown[]> };
  const deliveriesOf = (url: string) =>
    prisma.pushDelivery.findMany({ where: { subscription: { endpoint: url } }, orderBy: { createdAt: 'asc' } });
  const customerOf = async (url: string) => (await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: url } })).customerId;

  /** Cliente com cartão, promoções aceitas e `devices` aparelhos com push. */
  async function withDevices(devices = 1) {
    const s = await scenario();
    await credit(s.pos, s.ref, 1).expect(201); // cria o cartão
    const cards = await s.c.agent.get('/api/me/memberships').expect(200);
    await s.c.agent.patch(`/api/me/memberships/${cards.body[0].membershipId}/consent`).send({ marketingConsent: true }).expect(200);
    const subs = Array.from({ length: devices }, () => subscription());
    for (const sub of subs) await s.c.agent.post('/api/me/push/subscriptions').send(sub).expect(200);
    return { ...s, subs, sub: subs[0] };
  }

  afterEach(() => {
    delete process.env.PUSH_BATCH;
  });

  it('guarda o resultado de cada envio por aparelho', async () => {
    const { pos, ref, sub } = await withDevices();
    await credit(pos, ref, 1).expect(201);
    expect(await push.dispatch()).toBe(1);
    const [d] = await deliveriesOf(sub.endpoint);
    expect(d).toMatchObject({ status: 'SENT', attempts: 1, priority: 0, lastStatus: 201 });
    expect(d.sentAt).not.toBeNull();
  });

  it('cliente sem aparelho passa pela fila sem gerar envio', async () => {
    const { pos, c, ref } = await scenario();
    await credit(pos, ref, 1).expect(201);
    expect(await push.dispatch()).toBe(0);
    const n = (await c.agent.get('/api/me/notifications').expect(200)).body.items[0];
    const row = await prisma.notification.findUniqueOrThrow({ where: { id: n.id } });
    expect(row.pushedAt).not.toBeNull();
    expect(await prisma.pushDelivery.count({ where: { notificationId: n.id } })).toBe(0);
  });

  it('envio reservado e não concluído (queda do processo) volta para a fila quando a reserva vence', async () => {
    const { pos, ref, sub } = await withDevices();
    await credit(pos, ref, 1).expect(201);
    await queue().expand();
    expect(await queue().claim(10)).toHaveLength(1); // reservou e "caiu" antes de enviar

    await push.dispatch();
    expect(sent).toEqual([]); // ainda reservado

    await prisma.pushDelivery.updateMany({ where: { subscription: { endpoint: sub.endpoint } }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    await push.dispatch();
    expect(sent).toHaveLength(1);
    expect((await deliveriesOf(sub.endpoint))[0]).toMatchObject({ status: 'SENT', attempts: 2 });
  });

  it('movimentação sai antes de aviso, mesmo criada depois', async () => {
    const { pos, ref } = await withDevices(10);
    await pos.post('/api/admin/announcements').set('Idempotency-Key', randomUUID()).send({ title: 'Promoção', body: 'Hoje tem' }).expect(201);
    await credit(pos, ref, 1).expect(201);

    process.env.PUSH_BATCH = '10';
    expect(await push.dispatch()).toBe(10);
    expect(sent).toHaveLength(10);
    expect(sent.every((s) => s.payload.title !== 'Promoção')).toBe(true);

    sent = [];
    expect(await push.dispatch()).toBe(10);
    expect(sent.every((s) => s.payload.title === 'Promoção')).toBe(true);
  });

  it('movimentação antiga fica só no sino; aviso ainda vai dentro do prazo dele', async () => {
    const { pos, ref, sub } = await withDevices();
    await pos.post('/api/admin/announcements').set('Idempotency-Key', randomUUID()).send({ title: 'Promoção', body: 'Hoje tem' }).expect(201);
    await credit(pos, ref, 1).expect(201);
    await prisma.notification.updateMany({
      where: { customerId: await customerOf(sub.endpoint), pushedAt: null },
      data: { createdAt: new Date(Date.now() - 20 * 60_000) },
    });

    await push.dispatch();
    expect(sent.map((s) => s.payload.title)).toEqual(['Promoção']);
    expect(await deliveriesOf(sub.endpoint)).toHaveLength(1);
  });

  it('envio que passa do prazo na fila não sai', async () => {
    const { pos, ref, sub } = await withDevices();
    await credit(pos, ref, 1).expect(201);
    await queue().expand();
    await prisma.pushDelivery.updateMany({ where: { subscription: { endpoint: sub.endpoint } }, data: { expiresAt: new Date(Date.now() - 1000) } });

    await push.dispatch();
    expect(sent).toEqual([]);
    expect((await deliveriesOf(sub.endpoint))[0].status).toBe('EXPIRED');
  });

  it('notificação lida no app antes do envio não vai para o celular', async () => {
    const { pos, ref, sub } = await withDevices();
    await credit(pos, ref, 1).expect(201);
    await queue().expand();
    await prisma.notification.updateMany({ where: { customerId: await customerOf(sub.endpoint) }, data: { readAt: new Date() } });

    await push.dispatch();
    expect(sent).toEqual([]);
    expect((await deliveriesOf(sub.endpoint))[0].status).toBe('EXPIRED');
  });

  it('duas rodadas ao mesmo tempo não enviam duas vezes', async () => {
    const { pos, ref, sub } = await withDevices();
    for (let i = 0; i < 3; i++) await credit(pos, ref, 1).expect(201);

    await Promise.all([push.dispatch(), push.dispatch()]);
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((s) => s.payload.id)).size).toBe(3);
    expect((await deliveriesOf(sub.endpoint)).every((d) => d.status === 'SENT' && d.attempts === 1)).toBe(true);
  });

  it('remover o aparelho (410) tira da fila os outros envios dele', async () => {
    const { pos, ref, sub } = await withDevices();
    const { id: subscriptionId } = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: sub.endpoint } });
    failWith = { [sub.endpoint]: 410 };
    await credit(pos, ref, 1).expect(201);
    await credit(pos, ref, 1).expect(201);

    await push.dispatch();
    expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(0);
    expect(await prisma.pushDelivery.count({ where: { subscriptionId } })).toBe(0);
  });
});

describe('nova tentativa', () => {
  const deliveryOf = (url: string) => prisma.pushDelivery.findFirstOrThrow({ where: { subscription: { endpoint: url } } });
  /** Faz a hora da próxima tentativa já ter chegado. */
  const due = (url: string) =>
    prisma.pushDelivery.updateMany({ where: { subscription: { endpoint: url } }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
  const secondsUntil = (d: Date) => (d.getTime() - Date.now()) / 1000;

  async function pending() {
    const s = await scenario();
    const sub = subscription();
    await s.c.agent.post('/api/me/push/subscriptions').send(sub).expect(200);
    await credit(s.pos, s.ref, 1).expect(201);
    return sub;
  }

  it('erro do serviço (500) volta para a fila e é entregue na tentativa seguinte', async () => {
    const sub = await pending();
    failWith = { [sub.endpoint]: 500 };
    await push.dispatch();
    let d = await deliveryOf(sub.endpoint);
    expect(d).toMatchObject({ status: 'PENDING', attempts: 1, lastStatus: 500 });
    expect(secondsUntil(d.nextAttemptAt)).toBeGreaterThan(20);
    expect(secondsUntil(d.nextAttemptAt)).toBeLessThan(40);

    failWith = {};
    await push.dispatch();
    expect(sent).toEqual([]); // ainda não é hora

    await due(sub.endpoint);
    await push.dispatch();
    expect(sent).toHaveLength(1);
    d = await deliveryOf(sub.endpoint);
    expect(d).toMatchObject({ status: 'SENT', attempts: 2, lastStatus: 201 });
  });

  it('a espera dobra a cada tentativa', async () => {
    const sub = await pending();
    failWith = { [sub.endpoint]: 503 };
    await push.dispatch();
    await due(sub.endpoint);
    await push.dispatch();
    const d = await deliveryOf(sub.endpoint);
    expect(d.attempts).toBe(2);
    expect(secondsUntil(d.nextAttemptAt)).toBeGreaterThan(50);
    expect(secondsUntil(d.nextAttemptAt)).toBeLessThan(70);
  });

  it('limite de envios (429) respeita a espera pedida pelo serviço', async () => {
    const sub = await pending();
    failWith = { [sub.endpoint]: 429 };
    failHeaders = { 'retry-after': '300' };
    await push.dispatch();
    const d = await deliveryOf(sub.endpoint);
    expect(d).toMatchObject({ status: 'PENDING', lastStatus: 429 });
    expect(secondsUntil(d.nextAttemptAt)).toBeGreaterThan(290);
  });

  it('erro de rede ou tempo esgotado (sem status) também tenta de novo', async () => {
    const sub = await pending();
    failWith = { [sub.endpoint]: -1 };
    await push.dispatch();
    expect(await deliveryOf(sub.endpoint)).toMatchObject({ status: 'PENDING', attempts: 1, lastStatus: null });
  });

  it('recusa definitiva (400, 403) não tenta de novo', async () => {
    const sub = await pending();
    failWith = { [sub.endpoint]: 403 };
    await push.dispatch();
    expect(await deliveryOf(sub.endpoint)).toMatchObject({ status: 'FAILED', attempts: 1, lastStatus: 403 });
    expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(1);
  });

  it('desiste depois de 5 tentativas', async () => {
    const sub = await pending();
    failWith = { [sub.endpoint]: 500 };
    for (let i = 0; i < 5; i++) {
      await due(sub.endpoint);
      await push.dispatch();
    }
    expect(await deliveryOf(sub.endpoint)).toMatchObject({ status: 'FAILED', attempts: 5, lastStatus: 500 });
    await due(sub.endpoint);
    expect(await push.dispatch()).toBe(0);
  });

  it('se a próxima tentativa cairia depois do prazo, fica só no sino', async () => {
    const sub = await pending();
    failWith = { [sub.endpoint]: 500 };
    await prisma.notification.updateMany({ where: { pushedAt: null }, data: { createdAt: new Date(Date.now() - 14.8 * 60_000) } });
    await push.dispatch();
    expect(await deliveryOf(sub.endpoint)).toMatchObject({ status: 'EXPIRED', attempts: 1, lastStatus: 500 });
  });
});

describe('acompanhamento e limpeza', () => {
  const stats = async () =>
    (await request(app.getHttpServer()).get('/api/platform/push').set('X-Platform-Key', PLATFORM_KEY).expect(200)).body;

  it('a plataforma vê o tamanho da fila e o resultado dos envios', async () => {
    await request(app.getHttpServer()).get('/api/platform/push').expect(401);
    await prisma.pushDelivery.deleteMany();
    const { pos, c, ref } = await scenario();
    const sub = subscription();
    await c.agent.post('/api/me/push/subscriptions').send(sub).expect(200);
    await credit(pos, ref, 1).expect(201);
    await push.dispatch();

    failWith = { [sub.endpoint]: 500 };
    await credit(pos, ref, 1).expect(201);
    await push.dispatch();

    const s = await stats();
    expect(s).toMatchObject({
      enabled: true,
      queue: { pending: 1, pendingMovements: 1 },
      last24h: { sent: 1, failed: 0, expired: 0 },
      sentLastHour: 1,
    });
    expect(s.devices).toBeGreaterThanOrEqual(1);
    expect(s.queue.oldestPendingSeconds).toBeGreaterThanOrEqual(0);

    await prisma.pushDelivery.deleteMany();
    expect((await stats()).queue).toEqual({ pending: 0, pendingMovements: 0, oldestPendingSeconds: null });
  });

  it('envios encerrados há mais de 7 dias são apagados; os pendentes e os recentes ficam', async () => {
    await prisma.pushDelivery.deleteMany();
    const { pos, c, ref } = await scenario();
    await c.agent.post('/api/me/push/subscriptions').send(subscription()).expect(200);
    for (let i = 0; i < 3; i++) await credit(pos, ref, 1).expect(201);
    await push.dispatch();
    const [old, pending] = await prisma.pushDelivery.findMany();
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60_000);
    await prisma.pushDelivery.update({ where: { id: old.id }, data: { createdAt: eightDaysAgo } });
    await prisma.pushDelivery.update({ where: { id: pending.id }, data: { createdAt: eightDaysAgo, status: 'PENDING' } });

    expect(await push.cleanup()).toBe(1);
    const left = await prisma.pushDelivery.findMany();
    expect(left.map((d) => d.id)).not.toContain(old.id);
    expect(left).toHaveLength(2);
  });
});
