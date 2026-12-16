import { Injectable } from '@nestjs/common';
import { LoyaltyProgram } from '@prisma/client';
import { z } from 'zod';
import { AppError, conflict, notFound } from '../common/errors';
import { tr } from '../common/region';
import { weekdaysSchema } from '../common/schemas';
import { describeWeekdays } from '../common/time';
import { LoyaltyService, pluralize } from '../loyalty/loyalty.service';
import { MAX_AMOUNT_PER_ENTRY_CENTS, formatMoney } from '../loyalty/value';
import { MAX_POINTS } from '../loyalty/points';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { effectivePlan, withinLimit } from '../plans/plans';
import type { AdminCtx } from './admin.service';

const programBaseSchema = z.object({
  name: z.string().trim().min(2, tr('informe o nome do programa', 'indique o nome do programa')).max(60),
  /** SELO (padrão): o caixa lança selos. VALOR: o caixa informa o valor da compra. PONTOS: o caixa escolhe os produtos. */
  kind: z.enum(['SELO', 'VALOR', 'PONTOS']).default('SELO'),
  /** PONTOS: quanto vale 1 ponto no abatimento, em centavos (até R$ 100). */
  pointValueCents: z.number().int().min(1).max(10_000).nullish(),
  /** PONTOS: saldo mínimo para começar a trocar; vazio = a partir de 1 ponto. */
  minRedeemPoints: z.number().int().min(1).max(MAX_POINTS).nullish(),
  /** PONTOS: libera no caixa o lançamento dos pontos do cartão antigo, até o máximo por cliente. */
  migrationEnabled: z.boolean().default(false),
  migrationMaxPoints: z.number().int().min(1).max(MAX_POINTS).nullish(),
  /** VALOR: quanto vale 1 selo, em centavos (de R$ 0,01 a R$ 100.000). */
  stampValueCents: z.number().int().min(1).max(10_000_000).nullish(),
  /** VALOR: maior compra aceita num lançamento, em centavos (obrigatório; até o teto de proteção). */
  maxAmountPerEntryCents: z
    .number()
    .int()
    .min(1)
    .max(
      MAX_AMOUNT_PER_ENTRY_CENTS,
      tr(
        `a compra máxima por lançamento vai até ${formatMoney(MAX_AMOUNT_PER_ENTRY_CENTS)}`,
        `a compra máxima por registo vai até ${formatMoney(MAX_AMOUNT_PER_ENTRY_CENTS)}`,
      ),
    )
    .nullish(),
  unitLabel: z.string().trim().min(1).max(30),
  unitLabelPlural: z.string().trim().max(30).nullish(),
  goal: z.number().int().min(2).max(50),
  rewardDescription: z.string().trim().min(1).max(120),
  maxPerEntry: z.number().int().min(1).max(100),
  redeemWeekdays: weekdaysSchema,
  carryOverExcess: z.boolean(),
});

/** Programa por valor precisa do valor do selo e da compra máxima, que não pode ser menor que o selo. */
function kindRules(p: z.infer<typeof programBaseSchema>, ctx: z.RefinementCtx) {
  if (p.kind === 'PONTOS') {
    if (!p.pointValueCents) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pointValueCents'], message: tr('informe quanto vale 1 ponto', 'indique quanto vale 1 ponto') });
    if (p.migrationEnabled && !p.migrationMaxPoints) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['migrationMaxPoints'], message: tr('informe o máximo de pontos do cartão antigo', 'indique o máximo de pontos do cartão antigo') });
    }
    return;
  }
  if (p.kind !== 'VALOR') return;
  if (!p.stampValueCents) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['stampValueCents'], message: tr('informe quanto vale 1 selo', 'indique quanto vale 1 carimbo') });
  }
  if (!p.maxAmountPerEntryCents) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxAmountPerEntryCents'], message: tr('informe a compra máxima por lançamento', 'indique a compra máxima por registo') });
  } else if (p.stampValueCents && p.maxAmountPerEntryCents < p.stampValueCents) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxAmountPerEntryCents'], message: tr('a compra máxima não pode ser menor que o valor do selo', 'a compra máxima não pode ser inferior ao valor do carimbo') });
  }
}

/** O programa por pontos não tem meta, recompensa nem excedente: esses campos ficam com valores fixos, e o painel não os envia. */
function pointsDefaults(v: unknown) {
  if (!v || typeof v !== 'object' || (v as { kind?: unknown }).kind !== 'PONTOS') return v;
  return {
    ...v,
    unitLabel: 'ponto',
    unitLabelPlural: 'pontos',
    goal: 10,
    rewardDescription: 'Desconto na compra',
    maxPerEntry: 100,
    carryOverExcess: true,
  };
}

export const programInputSchema = z.preprocess(pointsDefaults, programBaseSchema.superRefine(kindRules));
export const programCreateSchema = z.preprocess(pointsDefaults, programBaseSchema.extend({ active: z.boolean().default(true) }).superRefine(kindRules));

export const productInputSchema = z.object({
  name: z.string().trim().min(1, tr('informe o nome do produto', 'indique o nome do produto')).max(80),
  priceCents: z.number().int().min(1, tr('informe o preço', 'indique o preço')).max(MAX_AMOUNT_PER_ENTRY_CENTS),
  points: z.number().int().min(1, tr('informe os pontos', 'indique os pontos')).max(MAX_POINTS),
  active: z.boolean().default(true),
});

/** O caixa mostra todos os produtos numa lista só: o teto evita uma tela impraticável. */
export const MAX_PRODUCTS = 100;

/** Limite de programas ativos vem do plano vigente do estabelecimento (`null` = ilimitado). */
export async function programLimit(tx: Tx, tenantId: string) {
  const eff = await effectivePlan(tx, tenantId);
  const active = await tx.loyaltyProgram.count({ where: { tenantId, active: true } });
  return { plan: eff.plan.code, planName: eff.plan.name, maxActive: eff.plan.maxActivePrograms, active };
}

function limitError(max: number) {
  return new AppError(
    409,
    'PROGRAM_LIMIT_REACHED',
    max === 1
      ? tr('Seu plano permite 1 programa ativo. Desative o atual antes de ativar outro.', 'O seu plano permite 1 programa ativo. Desative o atual antes de ativar outro.')
      : tr(
          `Seu plano permite até ${max} programas ativos. Desative um antes de ativar outro.`,
          `O seu plano permite até ${max} programas ativos. Desative um antes de ativar outro.`,
        ),
    { maxActive: max },
  );
}

@Injectable()
export class ProgramsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loyalty: LoyaltyService,
  ) {}

  private view(p: LoyaltyProgram, stats?: { members: number; rewardsAvailable: number }) {
    return {
      id: p.id,
      name: p.name,
      active: p.active,
      kind: p.kind,
      stampValueCents: p.stampValueCents,
      maxAmountPerEntryCents: p.maxAmountPerEntryCents,
      pointValueCents: p.pointValueCents,
      minRedeemPoints: p.minRedeemPoints,
      migrationEnabled: p.migrationEnabled,
      migrationMaxPoints: p.migrationMaxPoints,
      /** Com clientes, o tipo e o valor do selo não mudam (as sobras e os estornos dependem deles). O valor do ponto pode mudar. */
      valueLocked: (stats?.members ?? 0) > 0,
      goal: p.goal,
      rewardDescription: p.rewardDescription,
      unitLabel: p.unitLabel,
      unitLabelPlural: p.unitLabelPlural,
      unitLabelPluralResolved: pluralize(p.unitLabel, p.unitLabelPlural),
      maxPerEntry: p.maxPerEntry,
      redeemWeekdays: p.redeemWeekdays,
      redeemWeekdaysText: p.redeemWeekdays.length ? describeWeekdays(p.redeemWeekdays) : null,
      carryOverExcess: p.carryOverExcess,
      createdAt: p.createdAt,
      members: stats?.members ?? 0,
      rewardsAvailable: stats?.rewardsAvailable ?? 0,
    };
  }

  async list(ctx: AdminCtx) {
    const [programs, stats, limit] = await Promise.all([
      this.prisma.loyaltyProgram.findMany({ where: { tenantId: ctx.tenantId }, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] }),
      this.prisma.membership.groupBy({
        by: ['programId'],
        where: { tenantId: ctx.tenantId },
        _count: { _all: true },
        _sum: { cachedRewardsAvailable: true },
      }),
      programLimit(this.prisma, ctx.tenantId),
    ]);
    const byProgram = new Map(stats.map((s) => [s.programId, { members: s._count._all, rewardsAvailable: s._sum.cachedRewardsAvailable ?? 0 }]));
    return { limit, items: programs.map((p) => this.view(p, byProgram.get(p.id))) };
  }

  async get(ctx: AdminCtx, id: string) {
    const p = await this.loyalty.programOf(this.prisma, ctx.tenantId, id);
    const stats = await this.prisma.membership.aggregate({
      where: { programId: id },
      _count: { _all: true },
      _sum: { cachedRewardsAvailable: true },
    });
    return this.view(p, { members: stats._count._all, rewardsAvailable: stats._sum.cachedRewardsAvailable ?? 0 });
  }

  private data(input: z.infer<typeof programInputSchema>) {
    const byValue = input.kind === 'VALOR';
    const byPoints = input.kind === 'PONTOS';
    return {
      name: input.name,
      kind: input.kind,
      stampValueCents: byValue ? input.stampValueCents! : null,
      maxAmountPerEntryCents: byValue ? input.maxAmountPerEntryCents! : null,
      pointValueCents: byPoints ? input.pointValueCents! : null,
      minRedeemPoints: byPoints ? (input.minRedeemPoints ?? null) : null,
      migrationEnabled: byPoints && input.migrationEnabled,
      migrationMaxPoints: byPoints ? (input.migrationMaxPoints ?? null) : null,
      unitLabel: input.unitLabel,
      unitLabelPlural: input.unitLabelPlural || null,
      goal: input.goal,
      rewardDescription: input.rewardDescription,
      maxPerEntry: input.maxPerEntry,
      redeemWeekdays: [...new Set(input.redeemWeekdays)].sort(),
      carryOverExcess: input.carryOverExcess,
    };
  }

  async create(ctx: AdminCtx, input: z.infer<typeof programCreateSchema>) {
    const created = await this.prisma.$transaction(async (tx) => {
      if (input.active) {
        const limit = await programLimit(tx, ctx.tenantId);
        if (!withinLimit(limit.active, limit.maxActive)) throw limitError(limit.maxActive!);
      }
      return tx.loyaltyProgram.create({ data: { tenantId: ctx.tenantId, active: input.active, ...this.data(input) } });
    });
    return { ...(await this.list(ctx)), createdId: created.id };
  }

  /** RN-24: alterar a meta não afeta recompensas já liberadas (o custo fica gravado na recompensa). */
  async update(ctx: AdminCtx, id: string, input: z.infer<typeof programInputSchema>) {
    const current = await this.loyalty.programOf(this.prisma, ctx.tenantId, id);
    const data = this.data(input);
    // Com clientes, trocar o tipo ou o valor do selo deixaria sobras e estornos antigos inconsistentes.
    // O valor do ponto pode mudar: vale na hora para os saldos, e os resgates já feitos guardam o próprio desconto.
    if (data.kind !== current.kind || data.stampValueCents !== current.stampValueCents) {
      const members = await this.prisma.membership.count({ where: { programId: id } });
      if (members > 0) {
        throw conflict(
          'PROGRAM_VALUE_LOCKED',
          current.kind === 'PONTOS'
            ? 'Este programa já tem clientes: o tipo não pode mudar. Para outra regra, crie um programa novo.'
            : tr(
                'Este programa já tem clientes: o tipo e o valor do selo não podem mudar. Para outra regra, crie um programa novo.',
                'Este programa já tem clientes: o tipo e o valor do carimbo não podem mudar. Para outra regra, crie um programa novo.',
              ),
        );
      }
    }
    await this.prisma.loyaltyProgram.update({ where: { id }, data });
    return this.list(ctx);
  }

  // ───────────── Produtos do programa por pontos ─────────────

  private async pointsProgram(ctx: AdminCtx, id: string) {
    const p = await this.loyalty.programOf(this.prisma, ctx.tenantId, id);
    if (p.kind !== 'PONTOS') throw conflict('NOT_POINTS_PROGRAM', 'Este programa não é por pontos.');
    return p;
  }

  private async productOf(ctx: AdminCtx, programId: string, productId: string) {
    await this.pointsProgram(ctx, programId);
    const p = await this.prisma.programProduct.findFirst({ where: { id: productId, programId } });
    if (!p) throw notFound('Produto não encontrado.', 'PRODUCT_NOT_FOUND');
    return p;
  }

  async products(ctx: AdminCtx, programId: string) {
    const p = await this.pointsProgram(ctx, programId);
    return this.prisma.programProduct.findMany({
      where: { programId: p.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, priceCents: true, points: true, active: true },
    });
  }

  async createProduct(ctx: AdminCtx, programId: string, input: z.infer<typeof productInputSchema>) {
    await this.pointsProgram(ctx, programId);
    if ((await this.prisma.programProduct.count({ where: { programId } })) >= MAX_PRODUCTS) {
      throw conflict('PRODUCT_LIMIT_REACHED', `O programa pode ter até ${MAX_PRODUCTS} produtos.`);
    }
    await this.prisma.programProduct.create({ data: { programId, ...input } });
    return this.products(ctx, programId);
  }

  /** Vale para as próximas compras: cada lançamento guarda uma cópia do produto. */
  async updateProduct(ctx: AdminCtx, programId: string, productId: string, input: z.infer<typeof productInputSchema>) {
    const p = await this.productOf(ctx, programId, productId);
    await this.prisma.programProduct.update({ where: { id: p.id }, data: input });
    return this.products(ctx, programId);
  }

  async removeProduct(ctx: AdminCtx, programId: string, productId: string) {
    const p = await this.productOf(ctx, programId, productId);
    await this.prisma.programProduct.delete({ where: { id: p.id } });
    return this.products(ctx, programId);
  }

  async setActive(ctx: AdminCtx, id: string, active: boolean) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.loyalty.programOf(tx, ctx.tenantId, id);
      if (p.active === active) return;
      if (active) {
        // Trava a linha do estabelecimento para dois "ativar" simultâneos não furarem o limite.
        await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${ctx.tenantId}::uuid FOR UPDATE`;
        const limit = await programLimit(tx, ctx.tenantId);
        if (!withinLimit(limit.active, limit.maxActive)) throw limitError(limit.maxActive!);
      }
      await tx.loyaltyProgram.update({ where: { id }, data: { active } });
    });
    return this.list(ctx);
  }

  /** Só exclui programa que nunca teve cliente; os demais podem ser desativados. */
  async remove(ctx: AdminCtx, id: string) {
    await this.loyalty.programOf(this.prisma, ctx.tenantId, id);
    const members = await this.prisma.membership.count({ where: { programId: id } });
    if (members > 0) {
      throw conflict('PROGRAM_IN_USE', tr(
          'Este programa já tem clientes. Desative-o em vez de excluir, para manter o histórico.',
          'Este programa já tem clientes. Desative-o em vez de o eliminar, para manter o histórico.',
        ));
    }
    await this.prisma.$transaction([
      this.prisma.checkoutToken.deleteMany({ where: { programId: id } }),
      this.prisma.loyaltyProgram.delete({ where: { id } }),
    ]);
    return this.list(ctx);
  }
}
