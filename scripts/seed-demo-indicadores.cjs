/**
 * Dados de demonstração para ver os indicadores de retorno do painel (só para ambiente local!).
 *
 *   cd apps/api
 *   DATABASE_URL=postgresql://acumulae:acumulae@localhost:5432/acumulae node ../../scripts/seed-demo-indicadores.cjs
 *
 * Cria (ou recria) o estabelecimento "exemplo-indicadores" no plano Profissional, com 13 meses de visitas de
 * clientes fictícios, e o gestor gestor-indicadores@acumulae.local / senha "demo4321". Os lançamentos seguem
 * as regras do ledger (crédito → recompensa liberada → resgate), então a reconciliação chega nos mesmos saldos.
 * Com PLAN=ESSENCIAL na frente do comando, o mesmo estabelecimento sai no Essencial (painel sem os gráficos).
 */
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const apiRequire = require('node:module').createRequire(path.join(process.cwd(), 'package.json'));
const { PrismaClient } = apiRequire('@prisma/client');
const bcrypt = apiRequire('bcryptjs');

if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? '')) {
  console.error('Recusado: este script só roda contra um banco local (DATABASE_URL em localhost).');
  process.exit(1);
}

const prisma = new PrismaClient();
const SLUG = 'exemplo-indicadores';
const MANAGER_EMAIL = 'gestor-indicadores@acumulae.local';
const PASSWORD = 'demo4321';
const CUSTOMER_EMAIL = (i) => `indicadores-${i}@acumulae.local`;
const PLAN = process.env.PLAN || 'PROFISSIONAL';
const GOAL = 8;
const REWARD = '1 pizza grande grátis';
const MONTHS = 13;
const DAY = 86_400_000;

// Sorteio com semente fixa: os mesmos dados a cada execução (só as datas andam com o calendário).
let seed = 20261204;
function rnd() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (list) => list[Math.floor(rnd() * list.length)];

const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elaine', 'Fábio', 'Gabi', 'Hugo', 'Íris', 'João', 'Karen', 'Léo', 'Marina', 'Nuno', 'Olívia', 'Paulo', 'Rita', 'Sérgio', 'Tati', 'Vítor'];
const LAST = ['Almeida', 'Barros', 'Costa', 'Dias', 'Esteves', 'Ferreira', 'Gomes', 'Lima', 'Martins', 'Nunes', 'Oliveira', 'Pereira', 'Ramos', 'Silva', 'Teixeira'];
/** Hábito de retorno, em dias: a maioria volta de 1 a 3 semanas, alguns uma vez por mês ou menos. */
const HABITS = [7, 7, 10, 14, 14, 14, 21, 21, 30, 30, 45, 75];

async function wipe() {
  const tenant = await prisma.tenant.findUnique({ where: { slug: SLUG }, select: { id: true } });
  const customers = await prisma.customer.findMany({ where: { email: { startsWith: 'indicadores-', endsWith: '@acumulae.local' } }, select: { id: true } });
  const customerIds = customers.map((c) => c.id);
  const staff = await prisma.staffUser.findUnique({ where: { email: MANAGER_EMAIL }, select: { id: true } });
  if (tenant) {
    const where = { tenantId: tenant.id };
    await prisma.$transaction([
      prisma.reward.deleteMany({ where }),
      prisma.ledgerEntry.deleteMany({ where: { ...where, reversesEntryId: { not: null } } }),
      prisma.ledgerEntry.deleteMany({ where }),
      prisma.checkoutToken.deleteMany({ where }),
      prisma.notification.deleteMany({ where }),
      prisma.announcement.deleteMany({ where }),
      prisma.membership.deleteMany({ where }),
      prisma.loyaltyProgram.deleteMany({ where }),
      prisma.staffInvite.deleteMany({ where }),
      prisma.staffMembership.deleteMany({ where }),
      prisma.staffSession.updateMany({ where, data: { tenantId: null, storeId: null } }),
      prisma.store.deleteMany({ where }),
      prisma.tenantBranding.deleteMany({ where }),
      prisma.tenant.delete({ where: { id: tenant.id } }),
    ]);
  }
  await prisma.customer.deleteMany({ where: { id: { in: customerIds }, memberships: { none: {} } } });
  if (staff && !(await prisma.staffMembership.count({ where: { staffUserId: staff.id } }))) {
    await prisma.$transaction([
      prisma.staffSession.deleteMany({ where: { staffUserId: staff.id } }),
      prisma.staffPasswordResetToken.deleteMany({ where: { staffUserId: staff.id } }),
      prisma.staffUser.delete({ where: { id: staff.id } }),
    ]);
  }
}

async function main() {
  await wipe();
  const now = Date.now();
  const termsVersion = currentTermsVersion();

  const tenant = await prisma.tenant.create({
    data: {
      name: 'Pizzaria Exemplo (indicadores)',
      slug: SLUG,
      plan: PLAN,
      segment: null,
      showInDirectory: false,
      branding: { create: { primaryColor: '#B91C1C', stampIcon: 'pizza' } },
      stores: { create: { name: 'Centro', slug: 'centro', city: 'Joinville', state: 'SC' } },
    },
    include: { stores: true },
  });
  const storeId = tenant.stores[0].id;
  const program = await prisma.loyaltyProgram.create({
    data: { tenantId: tenant.id, name: 'Pizza', unitLabel: 'pizza', unitLabelPlural: 'pizzas', goal: GOAL, rewardDescription: REWARD },
  });
  const manager = await prisma.staffUser.upsert({
    where: { email: MANAGER_EMAIL },
    update: { passwordHash: await bcrypt.hash(PASSWORD, 11), status: 'ACTIVE' },
    create: { name: 'Gestor Demonstração', email: MANAGER_EMAIL, passwordHash: await bcrypt.hash(PASSWORD, 11) },
  });
  await prisma.staffMembership.create({ data: { staffUserId: manager.id, tenantId: tenant.id, role: 'MANAGER' } });

  const customers = [];
  const memberships = [];
  const entries = [];
  const rewards = [];
  let n = 0;

  // Entram mais clientes a cada mês (o programa vai pegando), com menos gente no mês que ainda está no começo.
  for (let monthsAgo = MONTHS - 1; monthsAgo >= 0; monthsAgo--) {
    const joining = between(14, 20) + (MONTHS - 1 - monthsAgo) * 2;
    for (let j = 0; j < joining; j++) {
      const first = now - monthsAgo * 30 * DAY - between(0, 29) * DAY;
      if (first > now) continue;
      const customerId = randomUUID();
      const membershipId = randomUUID();
      const habit = pick(HABITS);
      // Um terço vem uma vez e não volta; os outros voltam no próprio ritmo até desistirem.
      const oneTimer = rnd() < 0.33;
      const dropout = 0.08 + rnd() * 0.12;
      const visits = [];
      for (let at = first; at <= now; at += Math.max(1, Math.round(habit * (0.6 + rnd() * 0.9))) * DAY) {
        visits.push(at);
        if (oneTimer || rnd() < dropout) break;
      }

      let balance = 0;
      let available = [];
      let k = 0;
      const key = () => `demo-ind:${membershipId}:${k++}`;
      const base = { tenantId: tenant.id, storeId, membershipId, staffUserId: manager.id };
      for (const day of visits) {
        // Horário de pizzaria: almoço de vez em quando, noite quase sempre.
        const at = new Date(startOfDay(day) + (rnd() < 0.2 ? between(11, 13) : between(18, 22)) * 3_600_000 + between(0, 59) * 60_000);
        if (at.getTime() > now) continue;
        if (available.length && rnd() < 0.7) {
          const reward = available.shift();
          const entryId = randomUUID();
          entries.push({ ...base, id: entryId, type: 'RESGATE', quantity: 0, rewardsDelta: -1, source: 'QR_PESSOAL', rewardId: reward.id, idempotencyKey: key(), createdAt: at });
          Object.assign(reward, { status: 'RESGATADA', redeemedEntryId: entryId, redeemedAt: at, redeemedStoreId: storeId });
        }
        const quantity = rnd() < 0.25 ? 2 : 1;
        const creditId = randomUUID();
        entries.push({ ...base, id: creditId, type: 'CREDITO', quantity, source: rnd() < 0.85 ? 'QR_PESSOAL' : 'TELEFONE', idempotencyKey: key(), createdAt: at });
        balance += quantity;
        if (balance >= GOAL) {
          balance -= GOAL;
          const unlockId = randomUUID();
          const rewardId = randomUUID();
          entries.push({ ...base, id: unlockId, staffUserId: null, type: 'RECOMPENSA_LIBERADA', quantity: -GOAL, rewardsDelta: 1, source: 'SISTEMA', parentEntryId: creditId, rewardId, idempotencyKey: key(), createdAt: at });
          const reward = { id: rewardId, tenantId: tenant.id, membershipId, programId: program.id, description: REWARD, stampsCost: GOAL, status: 'DISPONIVEL', unlockedEntryId: unlockId, sourceEntryId: creditId, createdAt: at };
          rewards.push(reward);
          available.push(reward);
        }
      }
      const mine = entries.filter((e) => e.membershipId === membershipId && e.type === 'CREDITO');
      if (!mine.length) continue;
      const i = n++;
      customers.push({
        id: customerId,
        name: `${pick(FIRST)} ${pick(LAST)}`,
        email: CUSTOMER_EMAIL(i),
        birthDate: new Date(Date.UTC(between(1965, 2004), between(0, 11), between(1, 28))),
        termsAcceptedAt: mine[0].createdAt,
        termsVersion,
        createdAt: mine[0].createdAt,
      });
      memberships.push({
        id: membershipId,
        tenantId: tenant.id,
        customerId,
        programId: program.id,
        marketingConsent: rnd() < 0.6,
        marketingConsentAt: mine[0].createdAt,
        firstVisitAt: mine[0].createdAt,
        lastVisitAt: mine[mine.length - 1].createdAt,
        signupStoreId: storeId,
        cachedBalance: balance,
        cachedRewardsAvailable: available.length,
        createdAt: mine[0].createdAt,
      });
    }
  }

  await prisma.customer.createMany({ data: customers });
  await prisma.membership.createMany({ data: memberships });
  await prisma.ledgerEntry.createMany({ data: entries });
  await prisma.reward.createMany({ data: rewards });

  console.log(`Pronto: ${customers.length} clientes, ${entries.filter((e) => e.type === 'CREDITO').length} lançamentos e ${rewards.length} recompensas em "${tenant.name}" (plano ${PLAN}).`);
  console.log(`Entre em http://localhost:3000/painel/entrar com ${MANAGER_EMAIL} e a senha ${PASSWORD}.`);
}

/** Meia-noite (UTC-3) do dia em que cai o instante. */
function startOfDay(ms) {
  const offset = 3 * 3_600_000;
  return Math.floor((ms - offset) / DAY) * DAY + offset;
}

/** Versão atual dos Termos, para o app não pedir aceite de novo. */
function currentTermsVersion() {
  try {
    const src = require('node:fs').readFileSync(path.join(process.cwd(), 'src/common/terms.ts'), 'utf8');
    return src.match(/['"](\d{4}-\d{2}-\d{2})['"]/)?.[1] ?? null;
  } catch {
    return null;
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
