import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole } from '@prisma/client';
import { Request } from 'express';
import { bearerOrCookie } from '../auth/customer-auth.guard';
import { COOKIE_NAMES } from '../auth/cookies';
import { TokensService } from '../auth/tokens.service';
import { config } from '../common/config';
import { safeEqual } from '../common/crypto';
import { AppError, forbidden, unauthorized } from '../common/errors';
import { clientIp } from '../common/request';
import { PrismaService } from '../prisma/prisma.service';

/** Quem está chamando a API da plataforma. */
export interface PlatformPrincipal {
  /** `key` = chave da plataforma (scripts, Postman); `session` = usuário logado na área da plataforma. */
  via: 'key' | 'session';
  /** A chave vale como DEVELOPER: é a credencial raiz, com que se cria o primeiro usuário. */
  role: PlatformRole;
  userId: string | null;
  name: string | null;
}

declare module 'express' {
  interface Request {
    platform?: PlatformPrincipal;
  }
}

const PLATFORM_ROLES = 'acumulae:platform-roles';

/** Restringe a rota (ou o controller) a estes papéis. Sem o decorator, qualquer papel de plataforma entra. */
export const PlatformRoles = (...roles: PlatformRole[]) => SetMetadata(PLATFORM_ROLES, roles);

export const CurrentPlatform = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<Request>();
  if (!req.platform) throw unauthorized();
  return req.platform;
});

/**
 * RN-91: /api/platform/** aceita a chave da plataforma no header X-Platform-Key (comparada em tempo
 * constante, com a lista de IPs quando configurada) ou a sessão de um funcionário com papel de
 * plataforma. A sessão precisa ser recente: passado o prazo, pede login de novo, mesmo que o painel
 * do estabelecimento continue aberto. Chave errada e sessão sem permissão vão para o log de auditoria (RN-96).
 */
@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const roles = this.reflector.getAllAndOverride<PlatformRole[] | undefined>(PLATFORM_ROLES, [ctx.getHandler(), ctx.getClass()]);

    const usedKey = req.header('x-platform-key') !== undefined;
    const result = usedKey ? this.byKey(req) : await this.bySession(req);
    let error = result instanceof AppError ? result : null;
    const principal = result instanceof AppError ? null : result;
    if (principal && roles?.length && !roles.includes(principal.role)) {
      error = forbidden('Seu perfil não tem acesso a esta área.', 'PLATFORM_ROLE_REQUIRED');
    }

    if (error || !principal) {
      error ??= unauthorized();
      // Sem chave e sem sessão válida (visitante, ou token que venceu e o navegador renova em seguida)
      // não é tentativa de uso: fora do log. Chave errada e sessão sem permissão ficam registradas.
      if (usedKey || error.getStatus() === 403) await this.refused(req, error, principal);
      throw error;
    }
    req.platform = principal;
    return true;
  }

  private async refused(req: Request, error: AppError, principal: PlatformPrincipal | null) {
    await this.prisma.platformAuditLog
      .create({
        data: {
          action: `${req.method} ${req.path} [recusado]`,
          statusCode: error.getStatus(),
          sourceIp: clientIp(req),
          ...(principal?.userId ? { staffUserId: principal.userId } : {}),
        },
      })
      .catch(() => undefined);
  }

  private byKey(req: Request): PlatformPrincipal | AppError {
    const expected = config.platformApiKey;
    const given = req.header('x-platform-key') ?? '';
    if (!expected || !given || !safeEqual(given, expected)) {
      return unauthorized('Chave da plataforma inválida.', 'INVALID_PLATFORM_KEY');
    }
    const allowed = config.platformAllowedIps;
    if (allowed.length && !allowed.includes(clientIp(req))) {
      return forbidden('IP de origem não autorizado.', 'IP_NOT_ALLOWED');
    }
    return { via: 'key', role: 'DEVELOPER', userId: null, name: null };
  }

  private async bySession(req: Request): Promise<PlatformPrincipal | AppError> {
    const claims = await this.tokens.verifyAccess(bearerOrCookie(req, COOKIE_NAMES.staff.access) ?? '');
    if (!claims || claims.typ !== 'staff') return unauthorized();
    const session = await this.prisma.staffSession.findUnique({ where: { id: claims.sid }, include: { staffUser: true } });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() < now || session.staffUserId !== claims.sub) {
      return unauthorized('Sessão expirada.', 'SESSION_EXPIRED');
    }
    const user = session.staffUser;
    if (user.status !== 'ACTIVE') return unauthorized();
    if (!user.platformRole) return forbidden('Seu acesso não inclui a área da plataforma.', 'NOT_PLATFORM_USER');
    if (now - session.createdAt.getTime() > config.platformSessionHours * 3600_000) {
      return unauthorized('Por segurança, entre de novo para usar a área da plataforma.', 'PLATFORM_REAUTH');
    }
    return { via: 'session', role: user.platformRole, userId: user.id, name: user.name };
  }
}
