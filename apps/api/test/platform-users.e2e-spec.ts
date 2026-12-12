/**
 * Área da plataforma: usuários com papel (ADMIN e DEVELOPER) usando a API da plataforma pela sessão,
 * telas técnicas só do DEVELOPER e auditoria com autor.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { PLATFORM_KEY, createApp, createTenant, lastMail, managerAgent, platformAgent, resetDb, uniq } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
const key = () => ({
  get: (url: string) => request(app.getHttpServer()).get(url).set('X-Platform-Key', PLATFORM_KEY),
  post: (url: string) => request(app.getHttpServer()).post(url).set('X-Platform-Key', PLATFORM_KEY),
  patch: (url: string) => request(app.getHttpServer()).patch(url).set('X-Platform-Key', PLATFORM_KEY),
});

beforeAll(async () => {
  app = await createApp();
  prisma = app.get(PrismaService);
  await resetDb(app);
});

afterAll(async () => {
  await app.close();
});

/** A auditoria é gravada sem bloquear a resposta: espera ela aparecer. */
async function auditBy(staffUserId: string, action: string) {
  for (let i = 0; i < 20; i++) {
    const row = await prisma.platformAuditLog.findFirst({ where: { staffUserId, action }, orderBy: { createdAt: 'desc' } });
    if (row) return row;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`auditoria não encontrada: ${action}`);
}

describe('Primeiro acesso', () => {
  it('a chave cria o primeiro DEVELOPER, que define a senha pelo link e entra', async () => {
    const email = `dev-${uniq()}@example.com`;
    const r = await key().post('/api/platform/users').send({ name: 'Dev Um', email, role: 'DEVELOPER' }).expect(201);
    expect(r.body).toMatchObject({ email, role: 'DEVELOPER', hasPassword: false, created: true });
    expect(lastMail(app, email).text).toContain(r.body.setPasswordUrl);
    const hours = (new Date(r.body.setPasswordExpiresAt).getTime() - Date.now()) / 3600_000;
    expect(Math.round(hours)).toBe(72);

    const token = new URL(r.body.setPasswordUrl).searchParams.get('token');
    await request(app.getHttpServer()).post('/api/staff/auth/password/reset').send({ token, password: 'Plataforma#2026' }).expect(200);
    const agent = request.agent(app.getHttpServer());
    const login = await agent.post('/api/staff/auth/login').send({ email, password: 'Plataforma#2026' }).expect(200);
    // Sem estabelecimento: quem só administra a plataforma não tem onde trabalhar no caixa.
    expect(login.body).toMatchObject({ user: { email, platformRole: 'DEVELOPER' }, workplaces: [], context: null });

    const me = await agent.get('/api/platform/me').expect(200);
    expect(me.body).toEqual({ via: 'session', role: 'DEVELOPER', userId: r.body.id, name: 'Dev Um' });
  });

  it('repetir o convite de quem ainda não definiu a senha gera um link novo', async () => {
    const email = `dev-${uniq()}@example.com`;
    const first = await key().post('/api/platform/users').send({ name: 'Dev Dois', email, role: 'ADMIN' }).expect(201);
    const again = await key().post('/api/platform/users').send({ name: 'Dev Dois', email, role: 'ADMIN' }).expect(201);
    expect(again.body).toMatchObject({ id: first.body.id, created: false });
    expect(again.body.setPasswordUrl).not.toBe(first.body.setPasswordUrl);
  });

  it('valida os dados do usuário', async () => {
    await key().post('/api/platform/users').send({ name: 'X', email: 'x@example.com', role: 'DEVELOPER' }).expect(400);
    await key().post('/api/platform/users').send({ name: 'Fulano', email: 'invalido', role: 'DEVELOPER' }).expect(400);
    await key().post('/api/platform/users').send({ name: 'Fulano', email: 'f@example.com', role: 'MANAGER' }).expect(400);
  });
});

describe('Papéis', () => {
  it('ADMIN gerencia estabelecimentos e consulta os planos, mas não altera plano nem entra nas telas técnicas', async () => {
    const admin = await platformAgent(app, 'ADMIN');
    const slug = `adm-${uniq()}`;
    const created = await admin.agent
      .post('/api/platform/tenants')
      .send({ name: 'Bar do Admin', slug, store: { name: 'Matriz', slug: 'matriz' }, manager: { name: 'Gestora', email: `g-${slug}@example.com` } })
      .expect(201);
    const id = created.body.tenantId;

    await admin.agent.get('/api/platform/tenants').expect(200);
    await admin.agent.patch(`/api/platform/tenants/${id}`).send({ name: 'Bar Renomeado' }).expect(200);
    await admin.agent.post(`/api/platform/tenants/${id}/stores`).send({ name: 'Filial', slug: 'filial' }).expect(201);
    await admin.agent.post(`/api/platform/tenants/${id}/invites`).send({ email: `outro-${slug}@example.com` }).expect(201);
    await admin.agent.post(`/api/platform/tenants/${id}/suspend`).expect(200);
    await admin.agent.post(`/api/platform/tenants/${id}/reactivate`).expect(200);
    await admin.agent.get('/api/platform/plans').expect(200);
    const segments = await admin.agent.get('/api/platform/segments').expect(200);
    expect(segments.body).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'PIZZARIA', label: 'Pizzaria' })]));

    for (const [method, url] of [
      ['get', '/api/platform/push'],
      ['post', '/api/platform/reconcile'],
      ['get', '/api/platform/audit'],
      ['get', '/api/platform/users'],
      ['post', '/api/platform/users'],
      ['patch', `/api/platform/users/${admin.id}`],
      // Planos: o ADMIN só consulta; criar ou alterar é do DEVELOPER.
      ['put', '/api/platform/plans/DOADMIN'],
      ['put', '/api/platform/plans/ESSENCIAL'],
    ] as const) {
      const r = await admin.agent[method](url).send({}).expect(403);
      expect(r.body.code).toBe('PLATFORM_ROLE_REQUIRED');
    }
    // A recusa fica no log com o autor.
    const refused = await auditBy(admin.id, 'GET /api/platform/push [recusado]');
    expect(refused.statusCode).toBe(403);
  });

  it('DEVELOPER faz o mesmo e ainda entra nas telas técnicas', async () => {
    const dev = await platformAgent(app, 'DEVELOPER');
    const t = await createTenant(app);
    await dev.agent.get(`/api/platform/tenants/${t.tenantId}`).expect(200);
    await dev.agent.patch(`/api/platform/tenants/${t.tenantId}`).send({ name: 'Pelo dev' }).expect(200);
    await dev.agent.put('/api/platform/plans/DODEV').send({ name: 'Do dev' }).expect(200);
    const push = await dev.agent.get('/api/platform/push').expect(200);
    expect(push.body).toHaveProperty('queue.pending');
    const rec = await dev.agent.post(`/api/platform/reconcile?tenantId=${t.tenantId}`).expect(200);
    expect(rec.body).toHaveProperty('mismatches');
    const users = await dev.agent.get('/api/platform/users').expect(200);
    expect(users.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: dev.id, role: 'DEVELOPER', hasPassword: true })]));
  });

  it('gestor sem papel de plataforma e visitante não entram', async () => {
    const t = await createTenant(app);
    const manager = await managerAgent(app, t.managerInviteUrl);
    const r = await manager.get('/api/platform/tenants').expect(403);
    expect(r.body.code).toBe('NOT_PLATFORM_USER');
    await manager.post(`/api/platform/tenants/${t.tenantId}/suspend`).expect(403);
    expect((await manager.get('/api/staff/auth/me').expect(200)).body.user.platformRole).toBeNull();
    await request(app.getHttpServer()).get('/api/platform/tenants').expect(401);
    await request(app.getHttpServer()).get('/api/platform/me').expect(401);
  });
});

describe('Usuários da plataforma', () => {
  it('quem já tem conta no painel ganha o papel e continua com a mesma senha', async () => {
    const t = await createTenant(app);
    const manager = await managerAgent(app, t.managerInviteUrl);
    const email = (await manager.get('/api/staff/auth/me').expect(200)).body.user.email;
    const r = await key().post('/api/platform/users').send({ name: 'Outro Nome', email, role: 'ADMIN' }).expect(201);
    expect(r.body).toMatchObject({ role: 'ADMIN', hasPassword: true, created: false, name: 'Gestor Teste' });
    expect(r.body.setPasswordUrl).toBeUndefined();

    // A sessão que já existia passa a valer na plataforma, e o painel do estabelecimento continua.
    expect((await manager.get('/api/platform/me').expect(200)).body.role).toBe('ADMIN');
    await manager.get('/api/admin/dashboard').expect(200);
  });

  it('DEVELOPER troca o papel e tira o acesso de outro usuário, mas não mexe no próprio', async () => {
    const dev = await platformAgent(app, 'DEVELOPER');
    const other = await platformAgent(app, 'ADMIN');
    await other.agent.get('/api/platform/push').expect(403);

    const up = await dev.agent.patch(`/api/platform/users/${other.id}`).send({ role: 'DEVELOPER' }).expect(200);
    expect(up.body).toMatchObject({ id: other.id, role: 'DEVELOPER' });
    await other.agent.get('/api/platform/push').expect(200);

    await dev.agent.patch(`/api/platform/users/${other.id}`).send({ role: null }).expect(200);
    expect((await other.agent.get('/api/platform/tenants').expect(403)).body.code).toBe('NOT_PLATFORM_USER');
    // Sem papel, deixa de constar como usuário da plataforma.
    await dev.agent.patch(`/api/platform/users/${other.id}`).send({ role: 'ADMIN' }).expect(404);

    const self = await dev.agent.patch(`/api/platform/users/${dev.id}`).send({ role: null }).expect(400);
    expect(self.body.code).toBe('CANNOT_CHANGE_SELF');
    await dev.agent.patch(`/api/platform/users/${dev.id}`).send({ role: 'GERENTE' }).expect(400);
  });

  it('conta inativa não recebe papel', async () => {
    const email = `inativo-${uniq()}@example.com`;
    await prisma.staffUser.create({ data: { name: 'Inativo', email, status: 'INACTIVE' } });
    const r = await key().post('/api/platform/users').send({ name: 'Inativo', email, role: 'ADMIN' }).expect(409);
    expect(r.body.code).toBe('USER_INACTIVE');
  });
});

describe('Sessão e auditoria', () => {
  it('sessão antiga pede login de novo na plataforma, sem derrubar o resto', async () => {
    const dev = await platformAgent(app, 'DEVELOPER');
    await dev.agent.get('/api/platform/tenants').expect(200);
    await prisma.staffSession.updateMany({ where: { staffUserId: dev.id }, data: { createdAt: new Date(Date.now() - 13 * 3600_000) } });
    const r = await dev.agent.get('/api/platform/tenants').expect(401);
    expect(r.body.code).toBe('PLATFORM_REAUTH');
    await dev.agent.get('/api/staff/auth/me').expect(200);

    await dev.agent.post('/api/staff/auth/login').send({ email: dev.email, password: dev.password }).expect(200);
    await dev.agent.get('/api/platform/tenants').expect(200);
  });

  it('pela sessão, grava quem alterou e não grava as consultas', async () => {
    const dev = await platformAgent(app, 'DEVELOPER');
    const t = await createTenant(app);
    await dev.agent.get('/api/platform/tenants').expect(200);
    await dev.agent.post(`/api/platform/tenants/${t.tenantId}/suspend`).expect(200);

    const row = await auditBy(dev.id, 'POST /api/platform/tenants/:id/suspend');
    expect(row).toMatchObject({ targetType: 'tenant', targetId: t.tenantId, statusCode: 200 });
    expect(await prisma.platformAuditLog.count({ where: { staffUserId: dev.id, action: 'GET /api/platform/tenants' } })).toBe(0);

    const list = await dev.agent.get(`/api/platform/audit?targetId=${t.tenantId}`).expect(200);
    expect(list.body.items[0]).toMatchObject({
      action: 'POST /api/platform/tenants/:id/suspend',
      actor: { id: dev.id, name: 'Pessoa da Plataforma', email: dev.email },
    });
    // O cadastro do estabelecimento foi feito com a chave: sem autor.
    const byKey = list.body.items.find((i: { action: string }) => i.action === 'POST /api/platform/tenants');
    expect(byKey.actor).toBeNull();
  });

  it('a lista da auditoria pagina e filtra as chamadas que falharam', async () => {
    const dev = await platformAgent(app, 'DEVELOPER');
    await request(app.getHttpServer()).get('/api/platform/plans').set('X-Platform-Key', 'errada').expect(401);
    const failed = await dev.agent.get('/api/platform/audit?failed=true&pageSize=5').expect(200);
    expect(failed.body.pageSize).toBe(5);
    expect(failed.body.items.length).toBeGreaterThan(0);
    expect(failed.body.items.every((i: { statusCode: number }) => i.statusCode >= 400)).toBe(true);
    const all = await dev.agent.get('/api/platform/audit').expect(200);
    expect(all.body.total).toBeGreaterThan(failed.body.total);
    await dev.agent.get('/api/platform/audit?targetId=nao-uuid').expect(400);
  });

  it('o cadastro de usuário fica no log com o alvo', async () => {
    const dev = await platformAgent(app, 'DEVELOPER');
    const email = `novo-${uniq()}@example.com`;
    const r = await dev.agent.post('/api/platform/users').send({ name: 'Nova Pessoa', email, role: 'ADMIN' }).expect(201);
    const row = await auditBy(dev.id, 'POST /api/platform/users');
    expect(row).toMatchObject({ targetType: 'user', targetId: r.body.id, payloadSummary: { name: 'Nova Pessoa', email, role: 'ADMIN' } });
  });
});
