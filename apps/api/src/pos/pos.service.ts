import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { TokensService } from '../auth/tokens.service';
import { config } from '../common/config';
import { randomToken, sha256 } from '../common/crypto';
import { AppError, badRequest, notFound } from '../common/errors';
import { maskName, shortName } from '../common/names';
import { normalizePhone } from '../common/phone';
import { tr } from '../common/region';
import { LoyaltyService, assertAmount, redeemRestriction, summarize } from '../loyalty/loyalty.service';
import { ACTIVE_PRODUCTS, MAX_POINTS, PointItem, itemTotals, pointItemsSchema } from '../loyalty/points';
import { PersonalQrService } from '../loyalty/personal-qr.service';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const CHECKOUT_TTL_MINUTES = 10;
const REF_AUDIENCE = 'pos-customer';
const REF_TTL_SECONDS = 10 * 60;
/** Janela para confirmar um resgate depois de identificar o cliente. */
const REDEEM_WINDOW_SECONDS = 5 * 60;

export const resolveQrSchema = z.object({ qr: z.string().trim().min(10).max(300) });
/** Selos (por selo), valor da compra em centavos (por valor) ou produtos (por pontos); o programa decide qual vale. */
const creditAmountFields = {
  quantity: z.number().int().min(1).max(100).nullish(),
  /** Teto só técnico: o limite de proteção (com mensagem clara) é conferido no crédito. */
  amountCents: z.number().int().min(1).max(100_000_000).nullish(),
  items: pointItemsSchema.nullish(),
};
const hasAmount = (b: { quantity?: number | null; amountCents?: number | null; items?: unknown[] | null }) =>
  b.quantity != null || b.amountCents != null || !!b.items?.length;
const amountMissing = () => ({
  message: tr('informe a quantidade ou o valor da compra', 'indique a quantidade ou o valor da compra'),
  path: ['quantity'],
});

export const creditSchema = z
  .object({
    customerRef: z.string().min(10).max(2000),
    /** Obrigatório quando o estabelecimento tem mais de um programa ativo. */
    programId: z.string().uuid().nullish(),
    ...creditAmountFields,
  })
  .refine(hasAmount, amountMissing);
export const redeemSchema = z.object({
  customerRef: z.string().min(10).max(2000),
  programId: z.string().uuid().nullish(),
  rewardId: z.string().uuid().nullish(),
  /** Quantas recompensas disponíveis usar agora (padrão 1). */
  quantity: z.number().int().min(1).max(50).default(1),
});
/** Abater uma compra com os pontos do cliente. */
export const redeemPointsSchema = z.object({
  customerRef: z.string().min(10).max(2000),
  programId: z.string().uuid(),
  purchaseCents: z.number().int().min(1).max(100_000_000),
  /** Quantos pontos o cliente quer usar; sem isso, todos os que couberem na compra. */
  points: z.number().int().min(1).nullish(),
  /** Valor do ponto mostrado na tela do caixa; se mudou, o resgate é recusado. */
  pointValueCents: z.number().int().min(1).nullish(),
});
/** Pontos do cartão fidelidade antigo, sem compra. */
export const migratePointsSchema = z.object({
  customerRef: z.string().min(10).max(2000),
  programId: z.string().uuid(),
  points: z.number().int().min(1).max(MAX_POINTS),
});
export const checkoutCreateSchema = z
  .object({
    programId: z.string().uuid().nullish(),
    ...creditAmountFields,
  })
  .refine(hasAmount, amountMissing);
export const idempotencyKeySchema = z
  .string({ required_error: 'header Idempotency-Key obrigatório' })
  .min(8, 'header Idempotency-Key obrigatório')
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/);

type RefSource = 'QR_PESSOAL' | 'TELEFONE';
interface CustomerRef {
  cid: string;
  tid: string;
  src: RefSource;
  iat: number;
}

export interface PosCtx {
  tenantId: string;
  storeId: string;
  staffUserId: string;
}

@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loyalty: LoyaltyService,
    private readonly qr: PersonalQrService,
    private readonly tokens: TokensService,
  ) {}

  private signRef(tenantId: string, customerId: string, src: RefSource) {
    return this.tokens.signShort(REF_AUDIENCE, { cid: customerId, tid: tenantId, src }, REF_TTL_SECONDS);
  }

  private async readRef(ctx: PosCtx, ref: string): Promise<CustomerRef> {
    const r = await this.tokens.verifyShort<CustomerRef>(REF_AUDIENCE, ref);
    if (!r || r.tid !== ctx.tenantId) throw badRequest('INVALID_CUSTOMER_REF', 'Leia o cliente novamente.');
    return r;
  }

  /** Programas ativos do estabelecimento (para escolher no caixa). */
  async programs(ctx: PosCtx) {
    const ps = await this.loyalty.activePrograms(this.prisma, ctx.tenantId);
    const products = await this.productsOf(ps);
    return ps.map((p) => ({
      ...summarize(null, p),
      maxPerEntry: p.maxPerEntry,
      maxAmountPerEntryCents: p.maxAmountPerEntryCents,
      products: products.get(p.id) ?? [],
    }));
  }

  /** Produtos ativos dos programas por pontos, para o caixa montar a compra. */
  private async productsOf(programs: Array<{ id: string; kind: string }>) {
    const ids = programs.filter((p) => p.kind === 'PONTOS').map((p) => p.id);
    if (!ids.length) return new Map<string, never[]>();
    const rows = await this.prisma.loyaltyProgram.findMany({ where: { id: { in: ids } }, select: { id: true, products: ACTIVE_PRODUCTS } });
    return new Map(rows.map((r) => [r.id, r.products]));
  }

  /**
   * O que o caixa vê sobre o cliente: apenas dados deste estabelecimento (RN-82).
   * Um item por programa ativo, mais os programas desativados em que ainda há recompensa a usar.
   */
  private async customerView(ctx: PosCtx, customerId: string, src: RefSource) {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer || customer.status !== 'ACTIVE') throw notFound('Cliente não encontrado.', 'CUSTOMER_NOT_FOUND');
    const [active, memberships] = await Promise.all([
      this.loyalty.activePrograms(this.prisma, ctx.tenantId),
      this.prisma.membership.findMany({
        where: { tenantId: ctx.tenantId, customerId },
        include: { program: true, rewards: { where: { status: 'DISPONIVEL' }, orderBy: { createdAt: 'asc' } } },
      }),
    ]);
    const byProgram = new Map(memberships.map((m) => [m.programId, m]));
    const programs = [
      ...active,
      ...memberships
        .filter((m) => !m.program.active && (m.cachedRewardsAvailable > 0 || (m.program.kind === 'PONTOS' && m.cachedBalance > 0)))
        .map((m) => m.program),
    ];
    const products = await this.productsOf(programs);
    const migrated = new Set(
      (
        await this.prisma.ledgerEntry.findMany({
          where: { membershipId: { in: memberships.map((m) => m.id) }, type: 'MIGRACAO', reversedBy: { is: null } },
          select: { membershipId: true },
        })
      ).map((e) => e.membershipId),
    );
    return {
      customerRef: await this.signRef(ctx.tenantId, customerId, src),
      source: src,
      name: src === 'TELEFONE' ? maskName(customer.name) : customer.name,
      firstVisit: !memberships.some((m) => m.firstVisitAt),
      programs: programs.map((p) => {
        const m = byProgram.get(p.id) ?? null;
        const restriction = redeemRestriction(p);
        return {
          ...summarize(m, p),
          maxPerEntry: p.maxPerEntry,
          maxAmountPerEntryCents: p.maxAmountPerEntryCents,
          products: products.get(p.id) ?? [],
          /** Programa por pontos: o caixa pode lançar os pontos do cartão antigo deste cliente (até `maxPoints`). */
          migration:
            p.kind === 'PONTOS' && p.active && p.migrationEnabled && p.migrationMaxPoints && !(m && migrated.has(m.id))
              ? { maxPoints: p.migrationMaxPoints }
              : null,
          rewards: (m?.rewards ?? []).map((r) => ({ id: r.id, description: r.description, unlockedAt: r.createdAt })),
          redeem: {
            // RN-61 (revisada): resgate com o cliente identificado pelo QR pessoal ou pelo telefone.
            allowed: !restriction,
            reason: restriction,
          },
        };
      }),
    };
  }

  async resolveQr(ctx: PosCtx, payload: string) {
    const customerId = this.qr.verify(payload);
    if (!customerId) {
      throw badRequest('INVALID_QR', tr(
        'QR inválido ou expirado. Peça para o cliente abrir o "Meu QR" de novo.',
        'QR inválido ou expirado. Peça ao cliente para abrir o "Meu QR" de novo.',
      ));
    }
    return this.customerView(ctx, customerId, 'QR_PESSOAL');
  }

  async findByPhone(ctx: PosCtx, phone: string) {
    const e164 = normalizePhone(phone);
    if (!e164) throw badRequest('INVALID_PHONE', tr('Telefone inválido.', 'Número de telemóvel inválido.'));
    const c = await this.prisma.customer.findUnique({ where: { phoneE164: e164 } });
    if (!c || c.status !== 'ACTIVE') {
      throw notFound(
        tr(
          'Nenhuma conta com este telefone. Gere um QR temporário para o cliente se cadastrar.',
          'Nenhuma conta com este número de telemóvel. Gere um QR temporário para o cliente se registar.',
        ),
        'CUSTOMER_NOT_FOUND',
      );
    }
    return this.customerView(ctx, c.id, 'TELEFONE');
  }

  async credit(ctx: PosCtx, body: z.infer<typeof creditSchema>, idempotencyKey: string) {
    const ref = await this.readRef(ctx, body.customerRef);
    const r = await this.loyalty.credit({
      tenantId: ctx.tenantId,
      storeId: ctx.storeId,
      staffUserId: ctx.staffUserId,
      customerId: ref.cid,
      programId: body.programId,
      quantity: body.quantity,
      amountCents: body.amountCents,
      items: body.items,
      source: ref.src,
      idempotencyKey: `pos:${idempotencyKey}`,
    });
    return {
      entryId: r.entry.id,
      replay: r.replay,
      /** Selos que entraram (no programa por valor, os que a compra fechou). */
      stamps: r.stamps,
      amountCents: r.amountCents,
      rewardsUnlocked: r.rewardsUnlocked,
      discarded: r.discarded,
      card: r.card,
    };
  }

  /** Para resgatar, o cliente precisa ter sido identificado há pouco. */
  private async readFreshRef(ctx: PosCtx, customerRef: string) {
    const ref = await this.readRef(ctx, customerRef);
    if (Date.now() / 1000 - ref.iat > REDEEM_WINDOW_SECONDS) {
      throw new AppError(409, 'CUSTOMER_READ_EXPIRED', tr('A identificação expirou. Busque o cliente novamente.', 'A identificação expirou. Procure o cliente novamente.'));
    }
    return ref;
  }

  /** Programa por pontos: abate a compra com o saldo do cliente. */
  async redeemPoints(ctx: PosCtx, body: z.infer<typeof redeemPointsSchema>, idempotencyKey: string) {
    const ref = await this.readFreshRef(ctx, body.customerRef);
    const r = await this.loyalty.redeemPoints({
      ...ctx,
      customerId: ref.cid,
      programId: body.programId,
      purchaseCents: body.purchaseCents,
      points: body.points,
      expectedValueCents: body.pointValueCents,
      source: ref.src,
      idempotencyKey: `pos:${idempotencyKey}`,
    });
    const purchaseCents = r.entry.amountCents ?? 0;
    const discountCents = r.entry.discountCents ?? 0;
    return {
      entryId: r.entry.id,
      replay: r.replay,
      pointsUsed: -r.entry.quantity,
      purchaseCents,
      discountCents,
      toPayCents: purchaseCents - discountCents,
      card: r.card,
    };
  }

  /** Programa por pontos: lança os pontos do cartão antigo. */
  async migratePoints(ctx: PosCtx, body: z.infer<typeof migratePointsSchema>, idempotencyKey: string) {
    const ref = await this.readRef(ctx, body.customerRef);
    const r = await this.loyalty.migratePoints({
      ...ctx,
      customerId: ref.cid,
      programId: body.programId,
      points: body.points,
      source: ref.src,
      idempotencyKey: `pos:${idempotencyKey}`,
    });
    return { entryId: r.entry.id, replay: r.replay, points: r.entry.quantity, card: r.card };
  }

  async redeem(ctx: PosCtx, body: z.infer<typeof redeemSchema>, idempotencyKey: string) {
    const ref = await this.readFreshRef(ctx, body.customerRef);
    const r = await this.loyalty.redeem({
      tenantId: ctx.tenantId,
      storeId: ctx.storeId,
      staffUserId: ctx.staffUserId,
      customerId: ref.cid,
      programId: body.programId,
      rewardId: body.rewardId,
      quantity: body.quantity,
      source: ref.src,
      idempotencyKey: `pos:${idempotencyKey}`,
    });
    return {
      entryIds: r.entries.map((e) => e.id),
      replay: r.replay,
      redeemed: r.rewards.length,
      rewards: r.rewards.map((w) => ({ id: w.id, description: w.description, redeemedAt: w.redeemedAt })),
      card: r.card,
    };
  }

  // ───────────── QR temporário (RN-40 a RN-46) ─────────────

  async createCheckout(ctx: PosCtx, body: z.infer<typeof checkoutCreateSchema>) {
    const program = await this.loyalty.programForCredit(this.prisma, ctx.tenantId, body.programId);
    // Por valor, o token guarda o valor; os selos saem na hora do uso, somados à sobra do cliente.
    const byValue = program.kind === 'VALOR';
    let quantity = 0;
    let amountCents: number | null = null;
    let items: PointItem[] | null = null;
    if (program.kind === 'PONTOS') {
      items = await this.loyalty.resolveItems(this.prisma, program.id, body.items);
      ({ points: quantity, amountCents } = itemTotals(items));
    } else if (byValue) {
      assertAmount(program, body.amountCents);
      amountCents = body.amountCents;
    } else {
      if (body.quantity == null) throw badRequest('INVALID_QUANTITY', 'A quantidade deve ser um inteiro maior ou igual a 1.');
      if (body.quantity > program.maxPerEntry) {
        throw badRequest('QUANTITY_ABOVE_LIMIT', tr(`O máximo por lançamento é ${program.maxPerEntry}.`, `O máximo por registo é ${program.maxPerEntry}.`));
      }
      quantity = body.quantity;
    }
    const token = randomToken(22);
    const t = await this.prisma.checkoutToken.create({
      data: {
        tenantId: ctx.tenantId,
        storeId: ctx.storeId,
        programId: program.id,
        staffUserId: ctx.staffUserId,
        tokenHash: sha256(token),
        quantity,
        amountCents,
        items: items ? (items as unknown as Prisma.InputJsonValue) : undefined,
        expiresAt: new Date(Date.now() + CHECKOUT_TTL_MINUTES * 60_000),
      },
    });
    return { id: t.id, url: `${config.publicUrl}/c/${token}`, quantity, amountCents, expiresAt: t.expiresAt, programName: program.name };
  }

  async checkoutStatus(ctx: PosCtx, id: string) {
    const t = await this.prisma.checkoutToken.findFirst({
      where: { id, tenantId: ctx.tenantId },
      include: { usedBy: { select: { name: true } } },
    });
    if (!t) throw notFound('QR temporário não encontrado.');
    const status = t.usedAt ? 'USED' : t.cancelledAt ? 'CANCELLED' : t.expiresAt < new Date() ? 'EXPIRED' : 'PENDING';
    return {
      id: t.id,
      status,
      quantity: t.quantity,
      amountCents: t.amountCents,
      expiresAt: t.expiresAt,
      usedAt: t.usedAt,
      customerName: t.usedBy ? shortName(t.usedBy.name) : null,
    };
  }

  async cancelCheckout(ctx: PosCtx, id: string) {
    const r = await this.prisma.checkoutToken.updateMany({
      where: { id, tenantId: ctx.tenantId, usedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });
    if (!r.count) {
      const exists = await this.prisma.checkoutToken.findFirst({ where: { id, tenantId: ctx.tenantId } });
      if (!exists) throw notFound('QR temporário não encontrado.');
    }
    return this.checkoutStatus(ctx, id);
  }

  /** Últimos lançamentos da unidade, para conferência rápida (seção 7.2). */
  async recent(ctx: PosCtx) {
    const entries = await this.prisma.ledgerEntry.findMany({
      where: { tenantId: ctx.tenantId, storeId: ctx.storeId, type: { in: ['CREDITO', 'RESGATE', 'MIGRACAO'] } },
      orderBy: { createdAt: 'desc' },
      take: 15,
      include: {
        membership: { include: { customer: { select: { name: true } }, program: { select: { name: true } } } },
        staffUser: { select: { name: true } },
        reversedBy: { select: { id: true } },
      },
    });
    return entries.map((e) => ({
      programName: e.membership.program.name,
      id: e.id,
      type: e.type,
      quantity: e.quantity,
      amountCents: e.amountCents,
      discountCents: e.discountCents,
      source: e.source,
      createdAt: e.createdAt,
      customerName: shortName(e.membership.customer.name),
      staffName: e.staffUser?.name ?? null,
      reversed: !!e.reversedBy,
    }));
  }
}
