import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { AdminCtx } from '../admin/admin.service';
import { logoUrlOf } from '../common/branding';
import { AppError, badRequest } from '../common/errors';
import { tr } from '../common/region';
import { pageSchema } from '../common/schemas';
import { startOfMonthLocal } from '../common/time';
import { effectivePlan, lockTenant, planFeatureError, withinLimit } from '../plans/plans';
import { PrismaService } from '../prisma/prisma.service';

export const notificationsQuerySchema = z.object({
  /** Id da última notificação da página anterior. */
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/**
 * Para quem vai a notificação do estabelecimento. Sempre só quem aceitou promoções; os filtros
 * (aniversariantes do mês, inativos há N dias) exigem o plano com relatórios e valem também para a exportação de clientes.
 */
export const segmentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }),
  z.object({ type: z.literal('birthdays'), month: z.coerce.number().int().min(1).max(12) }),
  z.object({ type: z.literal('inactive'), days: z.coerce.number().int().refine((d) => [30, 60, 90].includes(d), 'use 30, 60 ou 90') }),
]);
export type Segment = z.infer<typeof segmentSchema>;

/** Unidade opcional: só os clientes dela (cadastro nela ou algum lançamento nela). Combina com qualquer filtro. */
const storeIdSchema = z.string().uuid().nullish();

export const announcementSchema = z.object({
  title: z.string().trim().min(3).max(80),
  body: z.string().trim().min(3).max(500),
  segment: segmentSchema.default({ type: 'all' }),
  storeId: storeIdSchema,
});

/** Prévia: o filtro (?type=...) e, opcionalmente, a unidade (?storeId=...). */
export const previewQuerySchema = segmentSchema.and(z.object({ storeId: storeIdSchema }));
export type PreviewQuery = z.infer<typeof previewQuerySchema>;

export function segmentKey(s: Segment) {
  return s.type === 'all' ? 'all' : s.type === 'birthdays' ? `birthdays:${s.month}` : `inactive:${s.days}`;
}

/** Condição extra do filtro sobre memberships (m) e customers (c). */
export function segmentWhere(s: Segment, now = new Date()): Prisma.Sql {
  if (s.type === 'birthdays') return Prisma.sql`AND c.birth_date IS NOT NULL AND EXTRACT(MONTH FROM c.birth_date) = ${s.month}`;
  if (s.type === 'inactive') return Prisma.sql`AND m.last_visit_at < ${new Date(now.getTime() - s.days * 86_400_000)}`;
  return Prisma.empty;
}

/**
 * Clientes da unidade: os que têm, em algum cartão do estabelecimento, a unidade de cadastro ou um lançamento
 * nela. Quem frequenta duas unidades é das duas.
 */
export function storeWhere(tenantId: string, storeId: string | null | undefined): Prisma.Sql {
  if (!storeId) return Prisma.empty;
  return Prisma.sql`AND m.customer_id IN (
    SELECT m2.customer_id FROM memberships m2
    WHERE m2.tenant_id = ${tenantId}::uuid
      AND (m2.signup_store_id = ${storeId}::uuid
        OR EXISTS (SELECT 1 FROM ledger_entries l WHERE l.store_id = ${storeId}::uuid AND l.membership_id = m2.id)))`;
}

/** Notificações do cliente (sino do app). */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(customerId: string, q: z.infer<typeof notificationsQuerySchema>) {
    const rows = await this.prisma.notification.findMany({
      where: { customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      include: {
        tenant: { select: { name: true, slug: true, branding: { select: { primaryColor: true, logoMime: true, version: true } } } },
      },
    });
    const page = rows.slice(0, q.limit);
    return {
      items: page.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        createdAt: n.createdAt,
        read: !!n.readAt,
        membershipId: n.membershipId,
        tenant: n.tenant
          ? {
              name: n.tenant.name,
              slug: n.tenant.slug,
              logoUrl: logoUrlOf(n.tenant.slug, n.tenant.branding),
              primaryColor: n.tenant.branding?.primaryColor ?? null,
            }
          : null,
      })),
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null,
      unread: await this.unreadCount(customerId),
    };
  }

  unreadCount(customerId: string) {
    return this.prisma.notification.count({ where: { customerId, readAt: null } });
  }

  async markRead(customerId: string, id: string) {
    await this.prisma.notification.updateMany({ where: { id, customerId, readAt: null }, data: { readAt: new Date() } });
    return { unread: await this.unreadCount(customerId) };
  }

  async markAllRead(customerId: string) {
    await this.prisma.notification.updateMany({ where: { customerId, readAt: null }, data: { readAt: new Date() } });
    return { unread: 0 };
  }
}

/** Avisos que o gestor manda aos clientes que aceitaram promoções do estabelecimento. */
@Injectable()
export class AnnouncementsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Clientes ativos do filtro (total) e quantos deles aceitaram promoções (audience, quem recebe).
   * Um cliente com 2 cartões conta 1.
   */
  private async count(tenantId: string, segment: Segment, storeId?: string | null) {
    const [r] = await this.prisma.$queryRaw<{ total: bigint; audience: bigint }[]>`
      SELECT COUNT(DISTINCT m.customer_id) AS total,
        COUNT(DISTINCT m.customer_id) FILTER (WHERE m.marketing_consent = true) AS audience
      FROM memberships m
      JOIN customers c ON c.id = m.customer_id AND c.status = 'ACTIVE'
      WHERE m.tenant_id = ${tenantId}::uuid ${segmentWhere(segment)} ${storeWhere(tenantId, storeId)}`;
    return { total: Number(r.total), audience: Number(r.audience) };
  }

  /** A unidade precisa ser do estabelecimento. */
  private async requireStore(db: Pick<PrismaService, 'store'>, tenantId: string, storeId: string | null | undefined) {
    if (!storeId) return null;
    const store = await db.store.findFirst({ where: { id: storeId, tenantId }, select: { id: true, name: true } });
    if (!store) throw badRequest('INVALID_STORE', 'Unidade inválida.');
    return store;
  }

  private async requireSegment(db: Parameters<typeof effectivePlan>[0], tenantId: string, segment: Segment) {
    if (segment.type === 'all') return;
    const { plan } = await effectivePlan(db, tenantId);
    if (!plan.reports) throw planFeatureError('Enviar para os filtros dos relatórios está disponível a partir do plano Profissional.');
  }

  /** Prévia do envio pelos relatórios: quantos estão no filtro, quantos recebem e o uso do mês. */
  async preview(ctx: AdminCtx, q: PreviewQuery) {
    const { storeId, ...segment } = q;
    await this.requireSegment(this.prisma, ctx.tenantId, segment);
    await this.requireStore(this.prisma, ctx.tenantId, storeId);
    const [eff, used, counts] = await Promise.all([
      effectivePlan(this.prisma, ctx.tenantId),
      this.usedThisMonth(this.prisma, ctx.tenantId),
      this.count(ctx.tenantId, segment, storeId),
    ]);
    return { ...counts, usage: { used, max: eff.maxAnnouncements } };
  }

  private usedThisMonth(db: Pick<PrismaService, 'announcement'>, tenantId: string, now = new Date()) {
    return db.announcement.count({ where: { tenantId, createdAt: { gte: startOfMonthLocal(now) } } });
  }

  /** Uso do mês, público e o histórico paginado (mais recentes primeiro). */
  async overview(ctx: AdminCtx, q: z.infer<typeof pageSchema> = { page: 1, pageSize: 20 }) {
    const [eff, used, audience, total, items, stores] = await Promise.all([
      effectivePlan(this.prisma, ctx.tenantId),
      this.usedThisMonth(this.prisma, ctx.tenantId),
      this.count(ctx.tenantId, { type: 'all' }).then((c) => c.audience),
      this.prisma.announcement.count({ where: { tenantId: ctx.tenantId } }),
      this.prisma.announcement.findMany({
        where: { tenantId: ctx.tenantId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { staffUser: { select: { name: true } }, store: { select: { id: true, name: true } } },
      }),
      this.prisma.store.findMany({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    ]);
    return {
      usage: { used, max: eff.maxAnnouncements },
      audience,
      /** Unidades ativas, para escolher para qual mandar (o painel mostra a escolha com 2 ou mais). */
      stores,
      total,
      page: q.page,
      pageSize: q.pageSize,
      items: items.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        recipients: a.recipients,
        segment: a.segment,
        store: a.store,
        createdAt: a.createdAt,
        sentBy: a.staffUser.name,
      })),
    };
  }

  /**
   * `idempotencyKey` (header Idempotency-Key): repetir o envio com a mesma chave, por clique duplo ou
   * nova tentativa depois de uma resposta perdida, devolve o aviso já enviado em vez de enviar outro.
   */
  async send(ctx: AdminCtx, input: z.infer<typeof announcementSchema>, idempotencyKey: string) {
    return this.prisma.$transaction(
      async (tx) => {
        // Trava o estabelecimento: dois envios simultâneos não furam o limite do mês nem repetem a mesma chave.
        await lockTenant(tx, ctx.tenantId);
        const existing = await tx.announcement.findUnique({
          where: { tenantId_idempotencyKey: { tenantId: ctx.tenantId, idempotencyKey } },
          select: { id: true, recipients: true },
        });
        if (existing) return { ...existing, replay: true };
        await this.requireSegment(tx, ctx.tenantId, input.segment);
        const store = await this.requireStore(tx, ctx.tenantId, input.storeId);
        const max = (await effectivePlan(tx, ctx.tenantId)).maxAnnouncements;
        if (max === 0) {
          throw planFeatureError(
            tr(
              'Seu plano não inclui notificações aos clientes. Mude de plano para enviar.',
              'O seu plano não inclui notificações aos clientes. Mude de plano para enviar.',
            ),
          );
        }
        if (!withinLimit(await this.usedThisMonth(tx, ctx.tenantId), max)) {
          throw new AppError(
            409,
            'ANNOUNCEMENT_LIMIT_REACHED',
            tr(
              `Seu plano permite ${max === 1 ? '1 notificação' : `${max} notificações`} por mês. O limite renova no dia 1º.`,
              `O seu plano permite ${max === 1 ? '1 notificação' : `${max} notificações`} por mês. O limite renova-se no dia 1.`,
            ),
            { max },
          );
        }
        const a = await tx.announcement.create({
          data: {
            tenantId: ctx.tenantId,
            staffUserId: ctx.staffUserId,
            title: input.title,
            body: input.body,
            segment: segmentKey(input.segment),
            storeId: store?.id ?? null,
            idempotencyKey,
            recipients: 0,
          },
        });
        // Uma notificação por cliente (não por cartão), ligada ao cartão do filtro com a visita mais recente.
        const recipients = await tx.$executeRaw`
          INSERT INTO notifications (id, customer_id, tenant_id, membership_id, announcement_id, kind, title, body, created_at)
          SELECT gen_random_uuid(), m.customer_id, m.tenant_id, m.id, ${a.id}::uuid, 'AVISO'::"NotificationKind", ${input.title}, ${input.body}, now()
          FROM (
            SELECT DISTINCT ON (m.customer_id) m.id, m.customer_id, m.tenant_id
            FROM memberships m
            JOIN customers c ON c.id = m.customer_id AND c.status = 'ACTIVE'
            WHERE m.tenant_id = ${ctx.tenantId}::uuid AND m.marketing_consent = true ${segmentWhere(input.segment)} ${storeWhere(ctx.tenantId, store?.id)}
            ORDER BY m.customer_id, m.last_visit_at DESC NULLS LAST, m.created_at DESC
          ) m`;
        if (!recipients) {
          throw new AppError(409, 'NO_RECIPIENTS', store
              ? `Ninguém ${input.segment.type === 'all' ? '' : 'neste filtro '}da unidade ${store.name} aceitou receber promoções. A notificação não foi enviada.`
              : input.segment.type === 'all'
                ? 'Nenhum cliente aceitou receber promoções ainda. A notificação não foi enviada.'
                : 'Ninguém neste filtro aceitou receber promoções. A notificação não foi enviada.');
        }
        await tx.announcement.update({ where: { id: a.id }, data: { recipients } });
        return { id: a.id, recipients, replay: false };
      },
      { timeout: 30_000 },
    );
  }
}
