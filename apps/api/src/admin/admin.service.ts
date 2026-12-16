import { Injectable } from '@nestjs/common';
import { LedgerType, Prisma, StaffRole } from '@prisma/client';
import { z } from 'zod';
import { addressData, addressInputSchema, addressView } from '../common/address';
import { config } from '../common/config';
import { badRequest, conflict, notFound } from '../common/errors';
import { maskPhone, normalizePhone } from '../common/phone';
import { BRANDING_SELECT, brandStyle, cardStyleSchema, isBaseCardStyle, logoDataUrlSchema, logoUrlOf, parseLogo, stampImageDataUrlSchema } from '../common/branding';
import {
  activeStores,
  EffectivePlan,
  effectivePlan,
  lockTenant,
  planFeatureError,
  staffInUse,
  staffLimitError,
  networkPlanRecommendation,
  storeLimitError,
  storesNeeded,
  visualAllowance,
  withinLimit,
} from '../plans/plans';
import { MAX_STAMP_IMAGE_BYTES, STAMP_ICONS, STAMP_IMAGE_SIDE, allowedStampIcons } from '../common/stamps';
import { SEGMENTS, SEGMENT_CODES } from '../common/segments';
import { emailSchema, hexColorSchema, pageSchema, slugSchema, weekdaysSchema } from '../common/schemas';
import { addDays, localDay, localToUtc, startOfMonthLocal } from '../common/time';
import { tr } from '../common/region';
import { LoyaltyService, isReversible, pluralize, summarize } from '../loyalty/loyalty.service';
import { pointsSummary } from '../loyalty/points';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { InvitesService } from '../staff/invites.service';
import { MAX_MONTHS_BACK, assertStore, dashboardQuerySchema, monthPeriod, periodFigures, shiftMonth, unlockedAt } from './insights.service';

export const brandingUpdateSchema = z
  .object({
    primaryColor: hexColorSchema.optional(),
    /** null = remove a secundária (a principal faz os dois papéis). */
    secondaryColor: hexColorSchema.nullable().optional(),
    cardStyle: cardStyleSchema.optional(),
    stampIcon: z.enum(STAMP_ICONS).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), () => ({ message: tr('informe ao menos um campo', 'indique pelo menos um campo') }));
export const logoUploadSchema = z.object({ image: logoDataUrlSchema.nullable() });
export const stampImageUploadSchema = z.object({ image: stampImageDataUrlSchema });


export const profileUpdateSchema = z.object({
  storeName: z.string().trim().min(1).max(120).optional(),
  address: addressInputSchema,
  /** null = sem segmento. */
  segment: z.enum(SEGMENT_CODES).nullable().optional(),
  /** Aparecer no guia de estabelecimentos do app. */
  showInDirectory: z.boolean().optional(),
  /** WhatsApp de atendimento, mostrado no cartão do cliente. null ou vazio = sem botão. */
  whatsapp: z.string().trim().max(30).nullable().optional(),
});
export const storeCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: slugSchema,
  address: addressInputSchema,
});
export const storeUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  address: addressInputSchema,
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});
export const staffInviteSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(1).max(120).nullish(),
  role: z.nativeEnum(StaffRole),
  storeIds: z.array(z.string().uuid()).default([]),
});
export const staffUpdateSchema = z.object({
  role: z.nativeEnum(StaffRole).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  storeIds: z.array(z.string().uuid()).optional(),
});
export const customersQuerySchema = pageSchema.extend({
  search: z.string().trim().max(100).optional(),
  programId: z.string().uuid().optional(),
});
export const ledgerQuerySchema = pageSchema.extend({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  storeId: z.string().uuid().optional(),
  staffUserId: z.string().uuid().optional(),
  type: z.nativeEnum(LedgerType).optional(),
  membershipId: z.string().uuid().optional(),
  programId: z.string().uuid().optional(),
});
export const reverseSchema = z.object({ reason: z.string().trim().min(3, tr('informe o motivo', 'indique o motivo')).max(300) });

export interface AdminCtx {
  tenantId: string;
  staffUserId: string;
  membershipId: string;
}

/** Painel do gestor (seção 7.3). Tudo filtrado pelo tenant do funcionário autenticado (RN-82). */
@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loyalty: LoyaltyService,
    private readonly invites: InvitesService,
  ) {}

  /**
   * Números do mês. `month` ("AAAA-MM") escolhe um mês anterior, só nos planos com relatórios;
   * sem ele, o mês corrente até agora.
   */
  async dashboard(ctx: AdminCtx, q: z.infer<typeof dashboardQuerySchema> = {}) {
    const t = ctx.tenantId;
    const period = monthPeriod(q.month);
    if ((!period.partial || q.storeId) && !(await this.plan(t)).reports) {
      throw planFeatureError(
        q.storeId ? 'Ver os números por unidade está disponível a partir do plano Profissional.' : 'Ver os meses anteriores está disponível a partir do plano Profissional.',
      );
    }
    await assertStore(this.prisma, t, q.storeId);
    const since = period.start;
    const [f, available, tenant, firstCard] = await Promise.all([
      periodFigures(this.prisma, t, since, period.partial ? undefined : period.end, q.storeId),
      // A resgatar agora; com unidade, as que foram liberadas nela.
      q.storeId
        ? this.prisma.$queryRaw<{ n: bigint }[]>`
            SELECT COUNT(*) AS n FROM rewards rw WHERE rw.tenant_id = ${t}::uuid AND rw.status = 'DISPONIVEL' ${unlockedAt(q.storeId)}`.then(([r]) => Number(r.n))
        : this.prisma.reward.count({ where: { tenantId: t, status: 'DISPONIVEL' } }),
      this.prisma.tenant.findUniqueOrThrow({ where: { id: t }, select: { createdAt: true } }),
      this.prisma.membership.aggregate({ where: { tenantId: t }, _min: { createdAt: true } }),
    ]);
    // Primeiro mês com algo para mostrar (o do cadastro ou o do primeiro cartão), até o limite do seletor.
    const oldest = shiftMonth(period.currentMonth, -MAX_MONTHS_BACK);
    const started = localDay(new Date(Math.min(tenant.createdAt.getTime(), firstCard._min.createdAt?.getTime() ?? Infinity))).slice(0, 7);
    const firstMonth = started < oldest ? oldest : started;
    const active = await this.loyalty.activePrograms(this.prisma, t);
    // Com um programa, os selos usam o nome dele ("rodízios"); com vários, o termo genérico.
    const generic = active.some((p) => p.kind === 'PONTOS') ? tr('selos e pontos', 'carimbos e pontos') : tr('selos', 'carimbos');
    const unitLabelPlural = active.length === 1 ? pluralize(active[0].unitLabel, active[0].unitLabelPlural) : generic;
    return {
      since,
      month: period.month,
      storeId: q.storeId ?? null,
      currentMonth: period.currentMonth,
      firstMonth,
      members: f.members,
      newMembersThisMonth: f.newMembers,
      stampsThisMonth: f.stamps,
      visitsThisMonth: f.entries,
      rewardsUnlockedThisMonth: f.rewardsUnlocked,
      rewardsRedeemedThisMonth: f.rewardsRedeemed,
      rewardsAvailableNow: available,
      unitLabelPlural,
      activePrograms: active.length,
    };
  }

  // ───────────── Identidade visual ─────────────

  /** Cores e modelo do cartão. A versão do branding sobe para invalidar caches (RN-108). */
  async updateBranding(ctx: AdminCtx, input: z.infer<typeof brandingUpdateSchema>) {
    const plan = await this.plan(ctx.tenantId);
    // Escolhas fora do plano vigente são recusadas; a cor secundária e os modelos básicos valem em todos os planos.
    if (input.stampIcon && !allowedStampIcons(plan.maxStampIcons).includes(input.stampIcon)) {
      throw planFeatureError(tr('Este ícone de selo não está disponível no seu plano.', 'Este ícone de carimbo não está disponível no seu plano.'));
    }
    if (!plan.cardCustomization && input.cardStyle && !isBaseCardStyle(input.cardStyle)) {
      throw planFeatureError('Este modelo de cartão está disponível a partir do plano Profissional.');
    }
    const data = { primaryColor: input.primaryColor, secondaryColor: input.secondaryColor, cardStyle: input.cardStyle, stampIcon: input.stampIcon };
    await this.prisma.tenantBranding.upsert({
      where: { tenantId: ctx.tenantId },
      create: { tenantId: ctx.tenantId, ...data },
      update: { ...data, version: { increment: 1 } },
    });
    return this.profile(ctx);
  }

  /** Logo enviado como data URL; guardado no banco (MVP). `null` remove. */
  async setLogo(ctx: AdminCtx, image: string | null) {
    const logo = image ? await parseLogo(image) : null;
    const fields = { logoData: logo?.data ?? null, logoMime: logo?.mime ?? null };
    await this.prisma.tenantBranding.upsert({
      where: { tenantId: ctx.tenantId },
      create: { tenantId: ctx.tenantId, ...fields },
      update: { ...fields, version: { increment: 1 } },
    });
    return this.profile(ctx);
  }

  /** Imagem própria do selo (substitui o ícone); `null` remove e volta para o ícone. */
  async setStampImage(ctx: AdminCtx, image: string | null) {
    if (image) {
      const plan = await this.plan(ctx.tenantId);
      if (!plan.customStampImage) throw planFeatureError(tr('Imagem própria no selo não está disponível no seu plano.', 'A imagem própria no carimbo não está disponível no seu plano.'));
    }
    const img = image ? await parseLogo(image, { maxBytes: MAX_STAMP_IMAGE_BYTES, side: STAMP_IMAGE_SIDE }) : null;
    const fields = { stampImageData: img?.data ?? null, stampImageMime: img?.mime ?? null };
    await this.prisma.tenantBranding.upsert({
      where: { tenantId: ctx.tenantId },
      create: { tenantId: ctx.tenantId, ...fields },
      update: { ...fields, version: { increment: 1 } },
    });
    return this.profile(ctx);
  }

  /** Plano vigente (o contratado, ou o Essencial depois da validade). */
  private async plan(tenantId: string) {
    return (await effectivePlan(this.prisma, tenantId)).plan;
  }

  // ───────────── Meu plano ─────────────

  /** Plano vigente, validade, recursos e uso de cada limite (`max: null` = ilimitado). */
  async planInfo(ctx: AdminCtx) {
    const eff = await effectivePlan(this.prisma, ctx.tenantId);
    const p = eff.plan;
    const [programs, stores, staff, announcements] = await Promise.all([
      this.prisma.loyaltyProgram.count({ where: { tenantId: ctx.tenantId, active: true } }),
      activeStores(this.prisma, ctx.tenantId),
      staffInUse(this.prisma, ctx.tenantId),
      this.prisma.announcement.count({ where: { tenantId: ctx.tenantId, createdAt: { gte: startOfMonthLocal() } } }),
    ]);
    const rec = await networkPlanRecommendation(this.prisma, eff, storesNeeded(stores, eff.maxStores));
    return {
      plan: { code: p.code, name: p.name, priceCents: p.priceCents, supportChannel: p.supportChannel },
      contracted: eff.contracted,
      expiresAt: eff.expiresAt,
      expired: eff.expired,
      limits: {
        activePrograms: { used: programs, max: p.maxActivePrograms },
        stores: { used: stores, max: eff.maxStores, included: p.includedStores, extraPriceCents: eff.expired ? null : p.extraStorePriceCents },
        staff: { used: staff, max: p.maxStaff },
        /** `max` = `perStore` × unidades permitidas (cota única do estabelecimento). */
        announcementsPerMonth: { used: announcements, max: eff.maxAnnouncements, perStore: p.announcementsPerStore },
      },
      features: {
        cardCustomization: p.cardCustomization,
        maxStampIcons: p.maxStampIcons,
        customStampImage: p.customStampImage,
        reports: p.reports,
        customerExport: p.customerExport,
        networkDashboard: p.networkDashboard,
      },
      /** A partir de 3 unidades sem o painel da rede (ex.: Profissional), o painel recomenda a Rede. */
      recommendation: rec
        ? { code: rec.code, name: rec.name, priceCents: rec.priceCents, includedStores: rec.includedStores, extraStorePriceCents: rec.extraStorePriceCents }
        : null,
    };
  }

  /**
   * Planos para comparar em Meu plano: os listados (`plans.listed`) e sempre o contratado, do mais barato
   * para o mais caro. Limites `null` = ilimitado.
   */
  async comparePlans(ctx: AdminCtx) {
    const eff = await effectivePlan(this.prisma, ctx.tenantId);
    const rows = await this.prisma.plan.findMany({
      where: { OR: [{ listed: true }, { code: eff.contracted.code }] },
      orderBy: [{ priceCents: 'asc' }, { code: 'asc' }],
    });
    return {
      current: eff.contracted.code,
      items: rows.map((p) => ({
        code: p.code,
        name: p.name,
        priceCents: p.priceCents,
        supportChannel: p.supportChannel,
        limits: {
          activePrograms: p.maxActivePrograms,
          includedStores: p.includedStores,
          extraStorePriceCents: p.extraStorePriceCents,
          staff: p.maxStaff,
          announcementsPerStore: p.announcementsPerStore,
        },
        features: {
          maxStampIcons: p.maxStampIcons,
          cardCustomization: p.cardCustomization,
          customStampImage: p.customStampImage,
          reports: p.reports,
          customerExport: p.customerExport,
          networkDashboard: p.networkDashboard,
        },
      })),
    };
  }

  // ───────────── Perfil (estabelecimento + unidade principal) ─────────────

  /** No MVP cada estabelecimento tem uma unidade; o perfil edita a primeira unidade ativa. */
  private async mainStore(tenantId: string) {
    const s =
      (await this.prisma.store.findFirst({ where: { tenantId, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } })) ??
      (await this.prisma.store.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' } }));
    if (!s) throw notFound('Unidade não encontrada.');
    return s;
  }

  async profile(ctx: AdminCtx) {
    const [tenant, branding, store, plan] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } }),
      this.prisma.tenantBranding.findUnique({ where: { tenantId: ctx.tenantId }, select: BRANDING_SELECT }),
      this.mainStore(ctx.tenantId),
      this.plan(ctx.tenantId),
    ]);
    return {
      tenant: { name: tenant.name, slug: tenant.slug, segment: tenant.segment, showInDirectory: tenant.showInDirectory, whatsapp: tenant.whatsapp, signupUrl: `${config.publicUrl}/e/${tenant.slug}` },
      segments: SEGMENTS,
      // O que o cliente vê hoje: o que o plano vigente não libera aparece no padrão.
      branding: {
        logoUrl: logoUrlOf(tenant.slug, branding),
        ...brandStyle(tenant.slug, branding, visualAllowance(plan)),
        version: branding?.version ?? 1,
      },
      /** O que o plano libera para o selo (o painel mostra os demais ícones bloqueados). */
      stampOptions: {
        icons: STAMP_ICONS,
        allowedIcons: allowedStampIcons(plan.maxStampIcons),
        customImage: plan.customStampImage,
        planName: plan.name,
      },
      store: { id: store.id, name: store.name, ...addressView(store) },
    };
  }

  async updateProfile(ctx: AdminCtx, input: z.infer<typeof profileUpdateSchema>) {
    const store = await this.mainStore(ctx.tenantId);
    // undefined = não mexe; null ou vazio = remove o botão do cartão.
    let whatsapp: string | null | undefined;
    if (input.whatsapp !== undefined) {
      whatsapp = input.whatsapp ? normalizePhone(input.whatsapp) : null;
      if (input.whatsapp && !whatsapp) {
        throw badRequest('INVALID_WHATSAPP', tr('WhatsApp inválido. Informe o número com DDD.', 'WhatsApp inválido. Indique o número completo.'));
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.store.update({ where: { id: store.id }, data: { name: input.storeName, ...addressData(input.address) } });
      if (input.segment !== undefined || input.showInDirectory !== undefined || whatsapp !== undefined) {
        await tx.tenant.update({ where: { id: ctx.tenantId }, data: { segment: input.segment, showInDirectory: input.showInDirectory, whatsapp } });
      }
    });
    return this.profile(ctx);
  }

  // ───────────── Unidades ─────────────

  async stores(ctx: AdminCtx) {
    const [tenant, stores] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } }),
      this.prisma.store.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { createdAt: 'asc' } }),
    ]);
    return stores.map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      ...addressView(s),
      status: s.status,
      signupUrl: `${config.publicUrl}/e/${tenant.slug}?u=${s.slug}`,
    }));
  }

  /** Bloqueia criar ou reativar além das unidades do plano; a mensagem recomenda o plano de rede quando for a 3ª unidade em diante. */
  private async ensureStoreSlot(tx: Tx, tenantId: string, eff: EffectivePlan) {
    const used = await activeStores(tx, tenantId);
    if (withinLimit(used, eff.maxStores)) return;
    throw storeLimitError(eff, await networkPlanRecommendation(tx, eff, used + 1));
  }

  async createStore(ctx: AdminCtx, input: z.infer<typeof storeCreateSchema>) {
    const dup = await this.prisma.store.findUnique({ where: { tenantId_slug: { tenantId: ctx.tenantId, slug: input.slug } } });
    if (dup) throw conflict('STORE_SLUG_EXISTS', 'Já existe uma unidade com este identificador.');
    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, ctx.tenantId);
      const eff = await effectivePlan(tx, ctx.tenantId);
      await this.ensureStoreSlot(tx, ctx.tenantId, eff);
      await tx.store.create({ data: { tenantId: ctx.tenantId, name: input.name, slug: input.slug, ...addressData(input.address) } });
    });
    return this.stores(ctx);
  }

  async updateStore(ctx: AdminCtx, id: string, input: z.infer<typeof storeUpdateSchema>) {
    const s = await this.prisma.store.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!s) throw notFound('Unidade não encontrada.');
    if (input.status === 'INACTIVE') {
      const active = await this.prisma.store.count({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' } });
      if (active <= 1 && s.status === 'ACTIVE') throw badRequest('LAST_STORE', 'O estabelecimento precisa de pelo menos uma unidade ativa.');
    }
    await this.prisma.$transaction(async (tx) => {
      if (input.status === 'ACTIVE' && s.status !== 'ACTIVE') {
        await lockTenant(tx, ctx.tenantId);
        const eff = await effectivePlan(tx, ctx.tenantId);
        await this.ensureStoreSlot(tx, ctx.tenantId, eff);
      }
      await tx.store.update({ where: { id }, data: { name: input.name, ...addressData(input.address), status: input.status } });
    });
    return this.stores(ctx);
  }

  // ───────────── Funcionários ─────────────

  async staff(ctx: AdminCtx) {
    const [members, stores, invites] = await Promise.all([
      this.prisma.staffMembership.findMany({
        where: { tenantId: ctx.tenantId },
        include: { staffUser: true, storeAccess: { include: { store: { select: { id: true, name: true } } } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.store.findMany({ where: { tenantId: ctx.tenantId }, select: { id: true, name: true } }),
      this.prisma.staffInvite.findMany({
        where: { tenantId: ctx.tenantId, usedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const storeName = new Map(stores.map((st) => [st.id, st]));
    return {
      members: members.map((m) => ({
        membershipId: m.id,
        userId: m.staffUserId,
        name: m.staffUser.name,
        email: m.staffUser.email,
        role: m.role,
        status: m.status,
        isMe: m.id === ctx.membershipId,
        stores: m.storeAccess.map((a) => a.store),
      })),
      pendingInvites: invites.map((i) => ({
        id: i.id,
        email: i.email,
        name: i.name,
        role: i.role,
        expiresAt: i.expiresAt,
        stores: i.role === 'MANAGER' ? [] : i.storeIds.map((id) => storeName.get(id)).filter((x): x is { id: string; name: string } => !!x),
      })),
    };
  }

  /**
   * Unidades de um atendente: só deste estabelecimento e pelo menos uma. Com uma unidade ativa só,
   * ela é usada quando nenhuma é informada. Gestor acessa todas (a lista é ignorada).
   */
  private async attendantStores(db: Tx | PrismaService, tenantId: string, storeIds: string[] | undefined) {
    const ids = [...new Set(storeIds ?? [])];
    if (ids.length) {
      const found = await db.store.count({ where: { tenantId, id: { in: ids } } });
      if (found !== ids.length) throw badRequest('INVALID_STORE', 'Unidade inválida.');
      return ids;
    }
    const active = await db.store.findMany({ where: { tenantId, status: 'ACTIVE' }, select: { id: true } });
    if (active.length === 1) return [active[0].id];
    throw badRequest('STORES_REQUIRED', tr('Selecione pelo menos uma unidade para o atendente.', 'Selecione pelo menos uma unidade para o operador.'));
  }

  async inviteStaff(ctx: AdminCtx, input: z.infer<typeof staffInviteSchema>) {
    input = { ...input, storeIds: input.role === 'MANAGER' ? [] : await this.attendantStores(this.prisma, ctx.tenantId, input.storeIds) };
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } });
    const { url, expiresAt } = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, ctx.tenantId);
      const { plan } = await effectivePlan(tx, ctx.tenantId);
      if (!withinLimit(await staffInUse(tx, ctx.tenantId), plan.maxStaff)) throw staffLimitError(plan.maxStaff!);
      return this.invites.create({ tenantId: ctx.tenantId, ...input }, tx);
    });
    await this.invites.sendEmail({ email: input.email, name: input.name, tenantName: tenant.name, role: input.role, url });
    return { inviteUrl: url, expiresAt };
  }

  async updateStaff(ctx: AdminCtx, membershipId: string, input: z.infer<typeof staffUpdateSchema>) {
    const m = await this.prisma.staffMembership.findFirst({ where: { id: membershipId, tenantId: ctx.tenantId } });
    if (!m) throw notFound('Funcionário não encontrado.');
    if (m.id === ctx.membershipId && (input.status === 'INACTIVE' || input.role === 'ATTENDANT')) {
      throw badRequest('CANNOT_DEMOTE_SELF', tr('Você não pode desativar nem rebaixar o próprio acesso.', 'Não pode desativar nem reduzir o seu próprio acesso.'));
    }
    await this.prisma.$transaction(async (tx) => {
      if (input.status === 'ACTIVE' && m.status !== 'ACTIVE') {
        await lockTenant(tx, ctx.tenantId);
        const { plan } = await effectivePlan(tx, ctx.tenantId);
        if (!withinLimit(await staffInUse(tx, ctx.tenantId), plan.maxStaff)) throw staffLimitError(plan.maxStaff!);
      }
      await tx.staffMembership.update({ where: { id: m.id }, data: { role: input.role, status: input.status } });
      // Atendente (inclusive quem acabou de virar atendente) precisa de unidade: as informadas ou as que já tinha.
      const role = input.role ?? m.role;
      if (role === 'ATTENDANT') {
        const current = input.storeIds ?? (await tx.staffStoreAccess.findMany({ where: { staffMembershipId: m.id } })).map((a) => a.storeId);
        const storeIds = await this.attendantStores(tx, ctx.tenantId, current);
        await tx.staffStoreAccess.deleteMany({ where: { staffMembershipId: m.id } });
        await tx.staffStoreAccess.createMany({ data: storeIds.map((storeId) => ({ staffMembershipId: m.id, storeId })) });
      }
      if (input.status === 'INACTIVE') {
        // Encerra as sessões que estavam neste estabelecimento.
        await tx.staffSession.updateMany({
          where: { staffUserId: m.staffUserId, tenantId: ctx.tenantId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    });
    return this.staff(ctx);
  }

  // ───────────── Clientes ─────────────

  /** Telefone só aparece por completo com consentimento de marketing (seção 10). */
  private contact(consent: boolean | null, phone: string | null) {
    return consent ? phone : maskPhone(phone);
  }

  async customers(ctx: AdminCtx, q: z.infer<typeof customersQuerySchema>) {
    const where: Prisma.MembershipWhereInput = { tenantId: ctx.tenantId, programId: q.programId };
    if (q.search) {
      const digits = q.search.replace(/\D/g, '');
      where.customer = {
        OR: [
          { name: { contains: q.search, mode: 'insensitive' } },
          ...(digits.length >= 4 ? [{ phoneE164: { contains: digits } }] : []),
        ],
      };
    }
    const [total, rows] = await Promise.all([
      this.prisma.membership.count({ where }),
      this.prisma.membership.findMany({
        where,
        include: { customer: true, program: true },
        orderBy: [{ lastVisitAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    const visits = await this.loyalty.visitCounts(ctx.tenantId, rows.map((r) => r.id));
    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      items: rows.map((m) => ({
        membershipId: m.id,
        name: m.customer.name,
        programId: m.programId,
        programName: m.program.name,
        phone: this.contact(m.marketingConsent, m.customer.phoneE164),
        marketingConsent: m.marketingConsent,
        balance: m.cachedBalance,
        goal: m.program.goal,
        points: pointsSummary(m.program, m.cachedBalance, m.firstRedeemedAt),
        rewardsAvailable: m.cachedRewardsAvailable,
        lastVisitAt: m.lastVisitAt,
        joinedAt: m.createdAt,
        visits: visits.get(m.id) ?? 0,
        deleted: m.customer.status === 'DELETED',
      })),
    };
  }

  async customer(ctx: AdminCtx, membershipId: string) {
    const m = await this.prisma.membership.findFirst({
      where: { id: membershipId, tenantId: ctx.tenantId },
      include: { customer: true, program: true, rewards: { orderBy: { createdAt: 'desc' } } },
    });
    if (!m) throw notFound('Cliente não encontrado.');
    const visits = await this.loyalty.visitCounts(ctx.tenantId, [m.id]);
    const ledger = await this.ledger(ctx, { page: 1, pageSize: 100, membershipId: m.id });
    return {
      membershipId: m.id,
      name: m.customer.name,
      phone: this.contact(m.marketingConsent, m.customer.phoneE164),
      email: m.marketingConsent ? m.customer.email : null,
      birthDate: m.marketingConsent && m.customer.birthDate ? m.customer.birthDate.toISOString().slice(0, 10) : null,
      marketingConsent: m.marketingConsent,
      joinedAt: m.createdAt,
      firstVisitAt: m.firstVisitAt,
      lastVisitAt: m.lastVisitAt,
      visits: visits.get(m.id) ?? 0,
      card: summarize(m, m.program),
      rewards: m.rewards.map((r) => ({ id: r.id, description: r.description, status: r.status, unlockedAt: r.createdAt, redeemedAt: r.redeemedAt })),
      ledger: ledger.items,
    };
  }

  // ───────────── Movimentações (RN-73) ─────────────

  async ledger(ctx: AdminCtx, q: z.infer<typeof ledgerQuerySchema>) {
    const where: Prisma.LedgerEntryWhereInput = {
      tenantId: ctx.tenantId,
      storeId: q.storeId,
      staffUserId: q.staffUserId,
      type: q.type,
      membershipId: q.membershipId,
      ...(q.programId ? { membership: { programId: q.programId } } : {}),
    };
    if (q.from || q.to) {
      where.createdAt = {
        ...(q.from ? { gte: localToUtc(q.from) } : {}),
        ...(q.to ? { lt: localToUtc(addDays(q.to, 1)) } : {}),
      };
    }
    const [total, rows] = await Promise.all([
      this.prisma.ledgerEntry.count({ where }),
      this.prisma.ledgerEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          membership: { include: { customer: { select: { name: true } }, program: { select: { name: true } } } },
          staffUser: { select: { name: true } },
          store: { select: { name: true } },
          reversedBy: { select: { id: true, createdAt: true, reason: true } },
        },
      }),
    ]);
    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      items: rows.map((e) => ({
        id: e.id,
        type: e.type,
        quantity: e.quantity,
        amountCents: e.amountCents,
        discountCents: e.discountCents,
        items: e.items,
        rewardsDelta: e.rewardsDelta,
        source: e.source,
        createdAt: e.createdAt,
        membershipId: e.membershipId,
        customerName: e.membership.customer.name,
        programName: e.membership.program.name,
        staffName: e.staffUser?.name ?? null,
        storeName: e.store?.name ?? null,
        reason: e.reason,
        reversesEntryId: e.reversesEntryId,
        reversedBy: e.reversedBy,
        reversible: isReversible(e.type) && !e.reversedBy,
      })),
    };
  }

  async reverse(ctx: AdminCtx, entryId: string, reason: string) {
    const r = await this.loyalty.reverse({ tenantId: ctx.tenantId, entryId, staffUserId: ctx.staffUserId, reason });
    return { reversalId: r.reversal.id, cancelledRewards: r.cancelledRewards };
  }
}
