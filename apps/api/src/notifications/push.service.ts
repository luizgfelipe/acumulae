import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import https from 'node:https';
import webpush from 'web-push';
import { z } from 'zod';
import { logoUrlOf } from '../common/branding';
import { config } from '../common/config';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Serviços de push dos navegadores. A API só envia para estes endereços: a URL vem do aparelho do
 * cliente e, sem a lista, daria para usar o envio para chamar endereços internos (SSRF).
 */
const PUSH_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge Android, Samsung Internet, Opera, Brave
  'push.services.mozilla.com', // Firefox
  'push.apple.com', // Safari e app instalado no iPhone (web.push.apple.com)
  'notify.windows.com', // Edge no Windows (wns2-*.notify.windows.com)
];

export function isAllowedPushEndpoint(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

const base64url = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[A-Za-z0-9_-]+=*$/);

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(1000).refine(isAllowedPushEndpoint, 'Serviço de notificações não suportado.'),
  keys: z.object({ p256dh: base64url(200), auth: base64url(100) }),
});

export const pushUnsubscribeSchema = z.object({ endpoint: z.string().max(1000) });

/** Aparelhos por cliente; o que estiver há mais tempo sem abrir o app sai primeiro. */
const MAX_DEVICES = 10;
/** Movimentação mais antiga que isso não vai mais para o celular (só fica no sino). O aviso tem prazo próprio (config). */
const MAX_AGE_MINUTES = 15;
/** Notificações que entram na fila por vez (é só SQL, pode ser bem maior que o lote de envio). */
const EXPAND_BATCH = 5_000;
/** Folga da reserva de um lote além do pior caso da rodada. */
const LEASE_SLACK_SECONDS = 30;
const TICK_MS = 3_000;

export interface PushPayload {
  id: string;
  title: string;
  body: string;
  /** Tela que abre ao tocar. */
  url: string;
  icon: string;
}

interface Target {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

type Sender = (target: Target, payload: string, options: webpush.RequestOptions) => Promise<unknown>;

/**
 * Notificações no celular (Web Push). Cada notificação do sino vai para os aparelhos do cliente que
 * ativaram o push. O envio roda fora da transação da movimentação, a cada poucos segundos, em duas partes:
 * as notificações novas viram linhas em `push_deliveries` (uma por aparelho) e um lote dessas linhas
 * é reservado e enviado. Movimentação sai antes de aviso, então um aviso para muitos clientes não
 * atrasa o "você ganhou um selo" de ninguém.
 */
@Injectable()
export class PushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Push');
  private timer?: NodeJS.Timeout;
  private running = false;
  /** Conexões reaproveitadas com os serviços de push (sem isso, um handshake TLS por envio). */
  private agent?: https.Agent;
  /** Trocado nos testes. */
  sender: Sender = (target, payload, options) => webpush.sendNotification(target, payload, options);

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    if (!config.push.enabled) {
      this.logger.log('VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY ausentes: notificações só no app (sem push no celular).');
      return;
    }
    if (process.env.NODE_ENV === 'test') return; // os testes chamam dispatch() direto
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.agent?.destroy();
  }

  publicConfig() {
    return { publicKey: config.push.enabled ? config.push.publicKey : null };
  }

  async subscribe(customerId: string, input: z.infer<typeof pushSubscriptionSchema>, userAgent?: string) {
    const data = {
      customerId,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
      lastSeenAt: new Date(),
    };
    // O endpoint é do navegador: se outra pessoa usava o mesmo aparelho, ele passa para quem está logado agora.
    // Primeiro aparelho: as notificações ainda pendentes ficam só no sino (quem ativa agora não recebe as antigas).
    if (!(await this.prisma.pushSubscription.count({ where: { customerId } }))) {
      await this.prisma.notification.updateMany({ where: { customerId, pushedAt: null }, data: { pushedAt: new Date() } });
    }
    const existing = await this.prisma.pushSubscription.findUnique({ where: { endpoint: input.endpoint } });
    if (existing && existing.customerId === customerId) {
      await this.prisma.pushSubscription.update({ where: { id: existing.id }, data });
    } else {
      await this.prisma.pushSubscription.deleteMany({ where: { endpoint: input.endpoint } });
      await this.prisma.pushSubscription.create({ data: { ...data, endpoint: input.endpoint } });
    }
    const extra = await this.prisma.pushSubscription.findMany({
      where: { customerId },
      orderBy: { lastSeenAt: 'desc' },
      skip: MAX_DEVICES,
      select: { id: true },
    });
    if (extra.length) await this.prisma.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
    return { enabled: true };
  }

  async unsubscribe(customerId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { customerId, endpoint } });
    return { enabled: false };
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      while ((await this.dispatch()) === config.push.batch) {
        /* ainda tem fila (ex.: aviso para muitos clientes) */
      }
    } catch (err) {
      this.logger.error(`Falha no envio de push: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /**
   * Uma rodada: põe as notificações novas na fila, reserva um lote de envios e envia.
   * Devolve quantos envios foram reservados.
   */
  async dispatch(): Promise<number> {
    if (!config.push.enabled) return 0;
    while ((await this.expand()) === EXPAND_BATCH) {
      /* aviso grande: entra na fila em partes */
    }

    const started = Date.now();
    const concurrency = config.push.concurrency;
    const claimed = await this.claim(concurrency);
    if (!claimed.length) return 0;

    const [notifications, subs] = await Promise.all([
      this.prisma.notification.findMany({
        where: { id: { in: [...new Set(claimed.map((c) => c.notification_id))] } },
        select: { id: true, tenantId: true, membershipId: true, title: true, body: true, readAt: true },
      }),
      this.prisma.pushSubscription.findMany({ where: { id: { in: [...new Set(claimed.map((c) => c.subscription_id))] } } }),
    ]);
    const tenants = await this.prisma.tenant.findMany({
      where: { id: { in: [...new Set(notifications.map((n) => n.tenantId).filter((t): t is string => !!t))] } },
      select: { id: true, slug: true, branding: { select: { logoMime: true, version: true } } },
    });
    const icons = new Map(tenants.map((t) => [t.id, logoUrlOf(t.slug, t.branding)]));
    const notificationById = new Map(notifications.map((n) => [n.id, n]));
    const subById = new Map(subs.map((s) => [s.id, s]));

    const expired: string[] = [];
    const jobs: Array<{ id: string; sub: (typeof subs)[number]; payload: string }> = [];
    // Movimentação antes de aviso; dentro de cada grupo, a mais antiga primeiro.
    claimed.sort((a, b) => a.priority - b.priority || a.created_at.getTime() - b.created_at.getTime());
    for (const c of claimed) {
      const n = notificationById.get(c.notification_id);
      const sub = subById.get(c.subscription_id);
      if (!n || !sub) continue; // apagados depois da reserva: o envio some junto (ON DELETE CASCADE)
      // Fora do prazo, ou já lida no app: não vai mais para o celular.
      if (c.expired || n.readAt) {
        expired.push(c.id);
        continue;
      }
      const payload: PushPayload = {
        id: n.id,
        title: n.title,
        body: n.body,
        url: n.membershipId ? `/cartao/${n.membershipId}` : '/notificacoes',
        icon: (n.tenantId && icons.get(n.tenantId)) || '/icons/icon-192.png',
      };
      jobs.push({ id: c.id, sub, payload: JSON.stringify(payload) });
    }

    this.agent ??= new https.Agent({ keepAlive: true, maxSockets: concurrency });
    const options: webpush.RequestOptions = {
      vapidDetails: { subject: config.push.subject, publicKey: config.push.publicKey, privateKey: config.push.privateKey },
      TTL: 24 * 60 * 60,
      urgency: 'normal',
      timeout: config.push.timeoutMs,
      agent: this.agent,
    };
    const sent: string[] = [];
    const failed = new Map<number | null, string[]>();
    const gone = new Set<string>();
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const { id, sub, payload } = jobs[next++];
        if (gone.has(sub.id)) continue;
        try {
          await this.sender({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, options);
          sent.push(id);
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode ?? null;
          // 404/410: o cliente desativou nas configurações ou desinstalou. Não adianta tentar de novo.
          if (status === 404 || status === 410) {
            gone.add(sub.id);
            continue;
          }
          failed.set(status, [...(failed.get(status) ?? []), id]);
          this.logger.warn(`Push recusado (${status ?? 'sem status'}) para ${new URL(sub.endpoint).host}: ${(err as Error).message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));

    if (sent.length) {
      await this.prisma.pushDelivery.updateMany({ where: { id: { in: sent } }, data: { status: 'SENT', sentAt: new Date(), lastStatus: 201 } });
    }
    if (expired.length) await this.prisma.pushDelivery.updateMany({ where: { id: { in: expired } }, data: { status: 'EXPIRED' } });
    for (const [status, ids] of failed) {
      await this.prisma.pushDelivery.updateMany({ where: { id: { in: ids } }, data: { status: 'FAILED', lastStatus: status } });
    }
    // Apagar o aparelho apaga também os envios dele que ainda estavam na fila.
    if (gone.size) await this.prisma.pushSubscription.deleteMany({ where: { id: { in: [...gone] } } });

    const failures = [...failed.values()].reduce((n, ids) => n + ids.length, 0);
    this.logger.log(
      `Rodada: ${claimed.length} envios em ${Date.now() - started} ms (${sent.length} entregues, ${failures} falhas, ${expired.length} fora do prazo, ${gone.size} aparelhos removidos)`,
    );
    return claimed.length;
  }

  /**
   * Converte as notificações novas em envios, um por aparelho do cliente, e marca `pushed_at`
   * (cliente sem aparelho também é marcado, para não ser relido a cada rodada).
   * Devolve quantas notificações passaram.
   */
  private async expand(): Promise<number> {
    const announcementMinutes = config.push.announcementTtlHours * 60;
    const rows = await this.prisma.$queryRaw<Array<{ picked: bigint }>>`
      WITH picked AS (
        SELECT p.id FROM notifications p
        WHERE p.pushed_at IS NULL
          AND p.created_at > now() - make_interval(mins => ${Math.max(MAX_AGE_MINUTES, announcementMinutes)}::int)
        ORDER BY p.created_at
        LIMIT ${EXPAND_BATCH}::int
        FOR UPDATE SKIP LOCKED
      ), marked AS (
        UPDATE notifications n SET pushed_at = now()
        FROM picked WHERE n.id = picked.id
        RETURNING n.id, n.customer_id, n.read_at,
          CASE WHEN n.kind = 'AVISO' THEN 1 ELSE 0 END AS priority,
          n.created_at + make_interval(mins => CASE WHEN n.kind = 'AVISO' THEN ${announcementMinutes}::int ELSE ${MAX_AGE_MINUTES}::int END) AS expires_at
      ), queued AS (
        INSERT INTO push_deliveries (id, notification_id, subscription_id, priority, expires_at)
        SELECT gen_random_uuid(), m.id, s.id, m.priority, m.expires_at
        FROM marked m
        JOIN push_subscriptions s ON s.customer_id = m.customer_id
        WHERE m.read_at IS NULL AND m.expires_at > now()
        ON CONFLICT (notification_id, subscription_id) DO NOTHING
      )
      SELECT count(*) AS picked FROM marked`;
    return Number(rows[0]?.picked ?? 0);
  }

  /**
   * Reserva um lote de envios: empurra `next_attempt_at` para depois do pior caso da rodada.
   * Se o processo cair antes de registrar o resultado, a reserva vence e o envio volta para a fila.
   * FOR UPDATE SKIP LOCKED deixa várias instâncias rodarem juntas sem pegar o mesmo envio.
   */
  private async claim(concurrency: number) {
    const batch = config.push.batch;
    const leaseSeconds = Math.ceil(batch / concurrency) * Math.ceil(config.push.timeoutMs / 1000) + LEASE_SLACK_SECONDS;
    return this.prisma.$queryRaw<
      Array<{ id: string; notification_id: string; subscription_id: string; priority: number; attempts: number; created_at: Date; expired: boolean }>
    >`
      UPDATE push_deliveries d
      SET next_attempt_at = now() + make_interval(secs => ${leaseSeconds}::int), attempts = d.attempts + 1
      WHERE d.id IN (
        SELECT c.id FROM push_deliveries c
        WHERE c.status = 'PENDING' AND c.next_attempt_at <= now()
        ORDER BY c.priority, c.next_attempt_at
        LIMIT ${batch}::int
        FOR UPDATE SKIP LOCKED
      )
      RETURNING d.id, d.notification_id, d.subscription_id, d.priority, d.attempts, d.created_at, (d.expires_at <= now()) AS expired`;
  }
}
