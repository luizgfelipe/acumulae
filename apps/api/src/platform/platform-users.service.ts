import { Injectable } from '@nestjs/common';
import { PlatformRole, StaffUser } from '@prisma/client';
import { z } from 'zod';
import { config } from '../common/config';
import { randomToken, sha256 } from '../common/crypto';
import { badRequest, conflict, notFound } from '../common/errors';
import { tr } from '../common/region';
import { emailSchema, pageSchema } from '../common/schemas';
import { greet, renderEmail } from '../mail/layout';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformPrincipal } from './platform.guard';

/** Validade do link para o novo usuário definir a senha. */
export const PLATFORM_INVITE_TTL_HOURS = 72;

const roleSchema = z.nativeEnum(PlatformRole);

export const platformUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  role: roleSchema,
});

/** `role: null` tira o acesso à área da plataforma (a conta e os estabelecimentos dela continuam). */
export const platformUserRoleSchema = z.object({ role: roleSchema.nullable() });

export const auditQuerySchema = pageSchema.extend({
  /** Só as chamadas sobre este estabelecimento ou usuário. */
  targetId: z.string().uuid().optional(),
  /** `true` = só as recusadas e as que deram erro (status 400 ou mais). */
  failed: z.enum(['true', 'false']).optional(),
});

const ROLE_LABEL: Record<PlatformRole, string> = { ADMIN: 'Administrador', DEVELOPER: 'Desenvolvedor' };

function view(u: StaffUser) {
  return { id: u.id, name: u.name, email: u.email, role: u.platformRole, status: u.status, hasPassword: !!u.passwordHash, createdAt: u.createdAt };
}

/** Usuários da área da plataforma e consulta ao log de auditoria (telas técnicas, só DEVELOPER). */
@Injectable()
export class PlatformUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async list() {
    const users = await this.prisma.staffUser.findMany({ where: { platformRole: { not: null } }, orderBy: { name: 'asc' } });
    return users.map(view);
  }

  /**
   * Dá o papel a um e-mail. Conta nova (ou ainda sem senha) recebe por e-mail o link para definir a
   * senha, que também volta na resposta. Quem já tem conta no painel continua com a mesma senha.
   * Repetir a chamada para uma conta sem senha gera um link novo.
   */
  async grant(input: z.infer<typeof platformUserSchema>) {
    const existing = await this.prisma.staffUser.findUnique({ where: { email: input.email } });
    if (existing && existing.status !== 'ACTIVE') {
      throw conflict('USER_INACTIVE', 'Esta conta está inativa. Reative o funcionário antes de dar acesso à plataforma.');
    }
    const user = existing
      ? await this.prisma.staffUser.update({ where: { id: existing.id }, data: { platformRole: input.role } })
      : await this.prisma.staffUser.create({ data: { name: input.name, email: input.email, platformRole: input.role } });

    if (user.passwordHash) return { ...view(user), created: !existing };

    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + PLATFORM_INVITE_TTL_HOURS * 3600_000);
    await this.prisma.staffPasswordResetToken.create({ data: { staffUserId: user.id, tokenHash: sha256(token), expiresAt } });
    const setPasswordUrl = `${config.publicUrl}/painel/redefinir-senha?token=${token}`;
    await this.mail.send({
      to: user.email,
      subject: 'Seu acesso à área da plataforma do Acumulaê',
      ...renderEmail(
        tr(
          {
            title: 'Acesso à área da plataforma',
            greeting: greet(user.name),
            paragraphs: [
              `Você recebeu acesso à área da plataforma do Acumulaê com o perfil ${ROLE_LABEL[input.role]}.`,
              'Para entrar, defina sua senha pelo botão abaixo.',
            ],
            button: { label: 'Definir minha senha', url: setPasswordUrl },
            notes: [`O link vale por ${PLATFORM_INVITE_TTL_HOURS} horas e só pode ser usado uma vez.`, 'Se você não esperava este acesso, ignore este e-mail.'],
          },
          {
            title: 'Acesso à área da plataforma',
            greeting: greet(user.name),
            paragraphs: [
              `Recebeu acesso à área da plataforma do Acumulaê com o perfil ${ROLE_LABEL[input.role]}.`,
              'Para entrar, defina a sua palavra-passe através do botão abaixo.',
            ],
            button: { label: 'Definir a palavra-passe', url: setPasswordUrl },
            notes: [`O link é válido durante ${PLATFORM_INVITE_TTL_HOURS} horas e só pode ser utilizado uma vez.`, 'Se não esperava este acesso, ignore este e-mail.'],
          },
        ),
      ),
    });
    return { ...view(user), created: !existing, setPasswordUrl, setPasswordExpiresAt: expiresAt.toISOString() };
  }

  /** Troca o papel ou tira o acesso. Ninguém altera o próprio papel: evita ficar sem nenhum DEVELOPER por engano. */
  async setRole(id: string, role: PlatformRole | null, actor: PlatformPrincipal) {
    const user = await this.prisma.staffUser.findUnique({ where: { id } });
    if (!user || !user.platformRole) throw notFound('Usuário da plataforma não encontrado.');
    if (actor.userId === id) throw badRequest('CANNOT_CHANGE_SELF', 'Você não pode alterar o seu próprio perfil. Peça a outro desenvolvedor.');
    const updated = await this.prisma.staffUser.update({ where: { id }, data: { platformRole: role } });
    return view(updated);
  }

  async audit(query: z.infer<typeof auditQuerySchema>) {
    const where = {
      ...(query.targetId ? { targetId: query.targetId } : {}),
      ...(query.failed === 'true' ? { statusCode: { gte: 400 } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.platformAuditLog.count({ where }),
      this.prisma.platformAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { staffUser: { select: { id: true, name: true, email: true } } },
      }),
    ]);
    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      items: rows.map((r) => ({
        id: r.id,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        payloadSummary: r.payloadSummary,
        statusCode: r.statusCode,
        sourceIp: r.sourceIp,
        createdAt: r.createdAt,
        /** null = chamada feita com a chave da plataforma. */
        actor: r.staffUser,
      })),
    };
  }
}
