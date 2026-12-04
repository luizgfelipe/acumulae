/**
 * Dados de demonstração para ver os indicadores de retorno do painel (só para ambiente local!).
 *
 *   cd apps/api
 *   DATABASE_URL=postgresql://acumulae:acumulae@localhost:5432/acumulae node ../../scripts/seed-demo-indicadores.cjs
 *
 * Cria (ou recria) o estabelecimento "exemplo-indicadores" no plano Profissional, com 13 meses de visitas de
 * clientes fictícios, e o gestor gestor-indicadores@acumulae.local / senha "demo4321". Os lançamentos seguem
 * as regras do ledger (crédito → recompensa liberada → resgate), então a reconciliação chega nos mesmos saldos.
 * Tem duas unidades, dois programas (por selo e por valor) e quatro notificações já enviadas, para todos os blocos aparecerem.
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
const SHOPPING_MONTHS = 7;
const VALUE_STAMP_CENTS = 5000;
const VALUE_GOAL = 10;
const VALUE_REWARD = "R$ 30 de desconto";
/** Notificações de demonstração: há quantos dias foram enviadas. */
const ANNOUNCEMENTS = [
  { daysAgo: 80, title: "Terça em dobro", body: "Toda terça, pizza grande vale 2 selos." },
  { daysAgo: 48, title: "Novo sabor na casa", body: "Venha provar a pizza de costela." },
  { daysAgo: 19, title: "Rodada de sobremesa", body: "Esta semana a sobremesa é por nossa conta." },
  { daysAgo: 3, title: "Fim de semana com borda grátis", body: "Sexta a domingo, borda recheada grátis." },
];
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
  const centroId = tenant.stores[0].id;
  // Segunda unidade, aberta há uns 7 meses, para o filtro por unidade: desde então, um terço dos clientes novos é dela.
  const shopping = await prisma.store.create({
    data: { tenantId: tenant.id, name: 'Shopping', slug: 'shopping', city: 'Joinville', state: 'SC', createdAt: new Date(now - SHOPPING_MONTHS * 30 * DAY) },
  });
  const program = await prisma.loyaltyProgram.create({
    data: { tenantId: tenant.id, name: 'Pizza', unitLabel: 'pizza', unitLabelPlural: 'pizzas', goal: GOAL, rewardDescription: REWARD },
  });
  // Segundo programa, por valor (R$ 50 = 1 ponto), para o ticket médio: parte dos clientes participa dos dois.
  const valueProgram = await prisma.loyaltyProgram.create({
    data: {
      tenantId: tenant.id,
      name: "Consumo no salão",
      kind: "VALOR",
      stampValueCents: VALUE_STAMP_CENTS,
      maxAmountPerEntryCents: 100_000,
      unitLabel: "ponto",
      unitLabelPlural: "pontos",
      goal: VALUE_GOAL,
      rewardDescription: VALUE_REWARD,
    },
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
      const storeId = monthsAgo < SHOPPING_MONTHS && rnd() < 0.35 ? shopping.id : centroId;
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
      const times = [];
      const key = () => `demo-ind:${membershipId}:${k++}`;
      const base = { tenantId: tenant.id, storeId, membershipId, staffUserId: manager.id };
      for (const day of visits) {
        // Horário de pizzaria: almoço de vez em quando, noite quase sempre.
        const at = new Date(startOfDay(day) + (rnd() < 0.2 ? between(11, 13) : between(18, 22)) * 3_600_000 + between(0, 59) * 60_000);
        if (at.getTime() > now) continue;
        times.push(at);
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
      // Quase metade também junta pontos pelo valor da compra, no mesmo dia da visita.
      if (rnd() < 0.45) {
        const valueMembershipId = randomUUID();
        const ticketBase = between(4500, 9000) + (MONTHS - 1 - monthsAgo) * 150;
        let points = 0;
        let leftover = 0;
        let unlocked = 0;
        let v = 0;
        const vkey = () => `demo-ind:${valueMembershipId}:${v++}`;
        const vbase = { tenantId: tenant.id, storeId, membershipId: valueMembershipId, staffUserId: manager.id };
        for (const t0 of times) {
          const at = new Date(t0.getTime() + 60_000);
          const amountCents = Math.round((ticketBase * (0.6 + rnd() * 0.9)) / 10) * 10;
          const total = leftover + amountCents;
          const quantity = Math.floor(total / VALUE_STAMP_CENTS);
          const creditId = randomUUID();
          entries.push({ ...vbase, id: creditId, type: "CREDITO", quantity, amountCents, leftoverDeltaCents: (total % VALUE_STAMP_CENTS) - leftover, source: "QR_PESSOAL", idempotencyKey: vkey(), createdAt: at });
          leftover = total % VALUE_STAMP_CENTS;
          points += quantity;
          while (points >= VALUE_GOAL) {
            points -= VALUE_GOAL;
            unlocked++;
            const unlockId = randomUUID();
            const rewardId = randomUUID();
            entries.push({ ...vbase, id: unlockId, staffUserId: null, type: "RECOMPENSA_LIBERADA", quantity: -VALUE_GOAL, rewardsDelta: 1, source: "SISTEMA", parentEntryId: creditId, rewardId, idempotencyKey: vkey(), createdAt: at });
            rewards.push({ id: rewardId, tenantId: tenant.id, membershipId: valueMembershipId, programId: valueProgram.id, description: VALUE_REWARD, stampsCost: VALUE_GOAL, status: "DISPONIVEL", unlockedEntryId: unlockId, sourceEntryId: creditId, createdAt: at });
          }
        }
        memberships.push({
          id: valueMembershipId,
          tenantId: tenant.id,
          customerId,
          programId: valueProgram.id,
          marketingConsent: null,
          firstVisitAt: times[0],
          lastVisitAt: times[times.length - 1],
          signupStoreId: storeId,
          cachedBalance: points,
          cachedRewardsAvailable: unlocked,
          cachedLeftoverCents: leftover,
          createdAt: times[0],
        });
      }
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

  // Notificações já enviadas, para o bloco "Depois das notificações": vão para quem aceitava promoções na data.
  // Entram como lidas e já passadas pela fila, para a API não tentar mandar nada para celular nenhum.
  for (const a of ANNOUNCEMENTS) {
    const sentAt = new Date(now - a.daysAgo * DAY);
    const to = memberships.filter((m) => m.programId === program.id && m.marketingConsent && m.createdAt < sentAt);
    if (!to.length) continue;
    const announcement = await prisma.announcement.create({
      data: { tenantId: tenant.id, staffUserId: manager.id, title: a.title, body: a.body, recipients: to.length, createdAt: sentAt },
    });
    await prisma.notification.createMany({
      data: to.map((m) => ({ customerId: m.customerId, tenantId: tenant.id, membershipId: m.id, announcementId: announcement.id, kind: "AVISO", title: a.title, body: a.body, readAt: sentAt, pushedAt: sentAt, createdAt: sentAt })),
    });
  }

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
