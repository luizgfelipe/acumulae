import { Plan, Prisma, SupportChannel } from '@prisma/client';
import { AppError } from '../common/errors';
import { tr } from '../common/region';
import { allowedStampIcons } from '../common/stamps';
import { formatMoney } from '../loyalty/value';
import type { Tx } from '../prisma/prisma.service';
import { localDay, localToUtc } from '../common/time';

/** Plano que passa a valer quando a validade do plano contratado acaba. */
export const FALLBACK_PLAN = 'ESSENCIAL';

/** Janela que define "cliente ativo" (visita nos últimos N dias). */
export const ACTIVE_CUSTOMER_DAYS = 90;

/** Plano dos pilotos (valor personalizado, cobrado à parte) e quantos meses de validade ele ganha quando a plataforma não informa outra. */
export const PILOT_PLAN = 'PILOTO';
export const PILOT_MONTHS = 1;

/** Fim do dia (fuso da instância) daqui a `months` meses; dia inexistente cai no último do mês. */
export function expiryAfterMonths(months: number, from = new Date()): Date {
  const [y, m, d] = localDay(from).split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const target = new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay)));
  return localToUtc(target.toISOString().slice(0, 10), '23:59:59.999');
}

type PlanFields =Omit<Plan, 'createdAt' | 'updatedAt'>;

/**
 * Grade padrão. As migrations 20261120090000_plans_grid e 20261121090000_pilot_professional semeiam os mesmos valores, e os testes recriam
 * a grade a partir daqui. Limites `null` = ilimitado. Preços em centavos, só informativos.
 */
export const DEFAULT_PLANS: PlanFields[] = [
  {
    // Mesmo que o Profissional, por PILOT_MONTHS mês. Valor personalizado, cobrado fora do sistema (priceCents 0 = sem preço de tabela).
    code: 'PILOTO',
    name: 'Piloto',
    priceCents: 0,
    maxActivePrograms: 3,
    includedStores: 1,
    extraStorePriceCents: 5990,
    maxStaff: 5,
    maxStampIcons: 15,
    customStampImage: true,
    cardCustomization: true,
    reports: true,
    customerExport: true,
    networkDashboard: false,
    announcementsPerStore: 5,
    supportChannel: SupportChannel.WHATSAPP,
    listed: false,
  },
  {
    code: 'ESSENCIAL',
    name: 'Essencial',
    priceCents: 5990,
    maxActivePrograms: 1,
    includedStores: 1,
    extraStorePriceCents: null,
    maxStaff: 2,
    maxStampIcons: 5,
    customStampImage: false,
    cardCustomization: false,
    reports: false,
    customerExport: false,
    networkDashboard: false,
    announcementsPerStore: 1,
    supportChannel: SupportChannel.EMAIL,
    listed: true,
  },
  {
    code: 'PROFISSIONAL',
    name: 'Profissional',
    priceCents: 7990,
    maxActivePrograms: 3,
    includedStores: 1,
    extraStorePriceCents: 5990,
    maxStaff: 5,
    maxStampIcons: 15,
    customStampImage: true,
    cardCustomization: true,
    reports: true,
    customerExport: true,
    networkDashboard: false,
    announcementsPerStore: 5,
    supportChannel: SupportChannel.WHATSAPP,
    listed: true,
  },
  {
    code: 'REDE',
    name: 'Rede',
    priceCents: 19990,
    maxActivePrograms: null,
    includedStores: 3,
    extraStorePriceCents: 4990,
    maxStaff: null,
    maxStampIcons: 15,
    customStampImage: true,
    cardCustomization: true,
    reports: true,
    customerExport: true,
    networkDashboard: true,
    announcementsPerStore: 8,
    supportChannel: SupportChannel.WHATSAPP_PRIORITARIO,
    listed: true,
  },
];

/** Campos do estabelecimento necessários para resolver o plano vigente. */
export const TENANT_PLAN_SELECT = { plan: true, planExpiresAt: true, extraStores: true, planRef: true } as const;
type TenantPlanRow = Prisma.TenantGetPayload<{ select: typeof TENANT_PLAN_SELECT }>;

export interface EffectivePlan {
  /** Plano que vale agora (o contratado, ou o ESSENCIAL se a validade acabou). */
  plan: Plan;
  /** Plano contratado, mesmo vencido. */
  contracted: { code: string; name: string };
  expiresAt: Date | null;
  expired: boolean;
  /** Unidades permitidas: inclusas + extras contratadas (extras não valem com o plano vencido). */
  maxStores: number;
  /** Notificações por mês: as do plano por unidade × unidades permitidas, numa cota única do estabelecimento. `null` = ilimitado. */
  maxAnnouncements: number | null;
}

type Db = Tx | Prisma.TransactionClient;

// O plano de reserva quase nunca muda: guarda por 1 minuto para não consultar a cada cartão listado.
let fallbackCache: { plan: Plan; at: number } | null = null;
async function fallbackPlan(db: Db): Promise<Plan | null> {
  if (fallbackCache && Date.now() - fallbackCache.at < 60_000) return fallbackCache.plan;
  const plan = await db.plan.findUnique({ where: { code: FALLBACK_PLAN } });
  if (plan) fallbackCache = { plan, at: Date.now() };
  return plan;
}
/** Para testes que alteram o plano de reserva. */
export function clearPlanCache() {
  fallbackCache = null;
}

export async function resolvePlan(db: Db, t: TenantPlanRow, now = new Date()): Promise<EffectivePlan> {
  const expired = !!t.planExpiresAt && t.planExpiresAt <= now;
  const plan = expired ? ((await fallbackPlan(db)) ?? t.planRef) : t.planRef;
  const maxStores = plan.includedStores + (expired ? 0 : t.extraStores);
  return {
    plan,
    contracted: { code: t.plan, name: t.planRef.name },
    expiresAt: t.planExpiresAt,
    expired,
    maxStores,
    maxAnnouncements: plan.announcementsPerStore === null ? null : plan.announcementsPerStore * maxStores,
  };
}

export async function effectivePlan(db: Db, tenantId: string, now = new Date()): Promise<EffectivePlan> {
  const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: TENANT_PLAN_SELECT });
  return resolvePlan(db, t, now);
}

/** O que o plano libera no visual do cartão (aplicado ao montar a identidade visual para o cliente). */
export interface VisualAllowance {
  /** Modelos extras de cartão (os básicos e a cor secundária valem em todos os planos). */
  cardCustomization: boolean;
  allowedStampIcons: string[];
  customStampImage: boolean;
}
export function visualAllowance(plan: Plan): VisualAllowance {
  return {
    cardCustomization: plan.cardCustomization,
    allowedStampIcons: allowedStampIcons(plan.maxStampIcons),
    customStampImage: plan.customStampImage,
  };
}

/** `null` = ilimitado. */
export const withinLimit = (used: number, max: number | null) => max === null || used < max;

/** Clientes distintos com visita nos últimos 90 dias (um cliente com cartão em 2 programas conta 1). */
export async function activeCustomers(db: Db, tenantId: string, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - ACTIVE_CUSTOMER_DAYS * 86_400_000);
  const rows = await db.membership.groupBy({ by: ['customerId'], where: { tenantId, lastVisitAt: { gte: since } } });
  return rows.length;
}

/**
 * Funcionários que ocupam vaga: gestores e atendentes ativos + convites pendentes (por e-mail, sem
 * contar duas vezes quem recebeu o convite de novo ou já faz parte da equipe).
 */
export async function staffInUse(db: Db, tenantId: string, now = new Date()): Promise<number> {
  const [members, invites] = await Promise.all([
    db.staffMembership.findMany({ where: { tenantId, status: 'ACTIVE' }, select: { staffUser: { select: { email: true } } } }),
    db.staffInvite.findMany({ where: { tenantId, usedAt: null, expiresAt: { gt: now } }, select: { email: true } }),
  ]);
  const emails = new Set(members.map((m) => m.staffUser.email.toLowerCase()));
  const pending = new Set(invites.map((i) => i.email.toLowerCase()).filter((e) => !emails.has(e)));
  return members.length + pending.size;
}

export async function activeStores(db: Db, tenantId: string): Promise<number> {
  return db.store.count({ where: { tenantId, status: 'ACTIVE' } });
}

/**
 * Trava a linha do estabelecimento: duas criações simultâneas não furam o limite.
 * FOR NO KEY UPDATE (e não FOR UPDATE) para não segurar quem só referencia o estabelecimento por
 * chave estrangeira: um lançamento no caixa não espera o envio de um aviso para muitos clientes.
 */
export async function lockTenant(tx: Tx, tenantId: string) {
  await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR NO KEY UPDATE`;
}

/** R$ 59,90 (sem depender do ICU do Node, que põe espaço não separável). Em PT, "59,90 €". */
const brl = (cents: number) => tr(`R$ ${(cents / 100).toFixed(2).replace('.', ',')}`, formatMoney(cents));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function staffLimitError(max: number) {
  return new AppError(
    409,
    'STAFF_LIMIT_REACHED',
    tr(
      `Seu plano permite até ${plural(max, 'funcionário', 'funcionários')}, contando os convites pendentes. Desative alguém ou mude de plano.`,
      `O seu plano permite até ${plural(max, 'funcionário', 'funcionários')}, incluindo os convites pendentes. Desative alguém ou mude de plano.`,
    ),
    { max },
  );
}

/**
 * Plano de rede recomendado (o listado mais barato com o painel da rede) quando o estabelecimento precisa de
 * pelo menos as unidades que ele inclui (3 na Rede) e o plano vigente não tem o painel. Ex.: Profissional
 * indo para a 3ª unidade. Com o plano vencido não recomenda (o aviso de renovação já aparece).
 */
export async function networkPlanRecommendation(db: Db, eff: EffectivePlan, storesNeeded: number): Promise<Plan | null> {
  if (eff.expired || eff.plan.networkDashboard) return null;
  const target = await db.plan.findFirst({ where: { listed: true, networkDashboard: true }, orderBy: [{ priceCents: 'asc' }, { code: 'asc' }] });
  return target && storesNeeded >= target.includedStores ? target : null;
}

/** Unidades de que o estabelecimento precisa: as contratadas, ou mais uma quando todas estão em uso. */
export const storesNeeded = (used: number, max: number) => Math.max(max, used >= max ? used + 1 : used);

/** Frase da recomendação do plano de rede (mensagens da API). */
export const networkPlanPitch = (p: Plan) =>
  tr(
    `A partir de ${plural(p.includedStores, 'unidade', 'unidades')}, recomendamos o plano ${p.name}: ${plural(p.includedStores, 'unidade inclusa', 'unidades inclusas')} por ${brl(p.priceCents)} por mês, com o painel da rede.`,
    `A partir de ${plural(p.includedStores, 'unidade', 'unidades')}, recomendamos o plano ${p.name}: ${plural(p.includedStores, 'unidade incluída', 'unidades incluídas')} por ${brl(p.priceCents)} por mês, com o painel da rede.`,
  );

export function storeLimitError(eff: EffectivePlan, recommended: Plan | null = null) {
  const p = eff.plan;
  const extra =
    p.extraStorePriceCents !== null && !eff.expired
      ? tr(
          ` Cada unidade extra custa ${brl(p.extraStorePriceCents)} por mês: fale com o suporte do Acumulaê para contratar.`,
          ` Cada unidade extra custa ${brl(p.extraStorePriceCents)} por mês: contacte o suporte do Acumulaê para contratar.`,
        )
      : ' Mude de plano para ter mais unidades.';
  const pitch = recommended ? ` ${networkPlanPitch(recommended)}` : '';
  const limit = tr(`Seu plano permite`, `O seu plano permite`);
  return new AppError(409, 'STORE_LIMIT_REACHED', `${limit} ${plural(eff.maxStores, 'unidade ativa', 'unidades ativas')}.${extra}${pitch}`, {
    max: eff.maxStores,
    recommendedPlan: recommended?.code ?? null,
  });
}

/** Recurso fora do plano vigente. */
export function planFeatureError(message: string) {
  return new AppError(403, 'PLAN_FEATURE_UNAVAILABLE', message);
}
