import { CallHandler, ExecutionContext, HttpException, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Request, Response } from 'express';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { clientIp } from '../common/request';
import { PrismaService } from '../prisma/prisma.service';

const SENSITIVE = /pass|secret|token|key/i;

function summarize(body: unknown, depth = 0): unknown {
  if (body === null || typeof body !== 'object' || depth > 3) return body;
  if (Array.isArray(body)) return body.slice(0, 10).map((v) => summarize(v, depth + 1));
  return Object.fromEntries(
    Object.entries(body as Record<string, unknown>).map(([k, v]) => [
      k,
      SENSITIVE.test(k) ? '[redacted]' : summarize(v, depth + 1),
    ]),
  );
}

/**
 * RN-96: as chamadas à API administrativa vão para o platform_audit_log, com o autor quando vêm da
 * área da plataforma. Com a chave, toda chamada é registrada. Pela sessão, só o que altera algo:
 * as consultas que as telas fazem a cada clique encheriam o log sem dizer nada.
 */
@Injectable()
export class PlatformAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('PlatformAudit');

  constructor(private readonly prisma: PrismaService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();
    if (req.platform?.via === 'session' && req.method === 'GET') return next.handle();

    const action = `${req.method} ${req.route?.path ?? req.path}`;
    const params = req.params ?? {};
    const isUser = action.includes('/users');

    const write = (statusCode: number, result?: unknown) => {
      const r = (result ?? {}) as Record<string, unknown>;
      const targetId = (params.id as string) ?? (r.tenantId as string) ?? (isUser ? (r.id as string) : null) ?? null;
      this.prisma.platformAuditLog
        .create({
          data: {
            action,
            targetType: isUser ? 'user' : 'tenant',
            targetId: targetId && /^[0-9a-f-]{36}$/i.test(targetId) ? targetId : null,
            payloadSummary: summarize(req.body ?? null) as object,
            statusCode,
            sourceIp: clientIp(req),
            staffUserId: req.platform?.userId ?? null,
          },
        })
        .catch((e) => this.logger.error(`Falha ao gravar auditoria: ${e.message}`));
    };

    return next.handle().pipe(
      tap((result) => write(res.statusCode, result)),
      catchError((err) => {
        write(err instanceof HttpException ? err.getStatus() : 500);
        return throwError(() => err);
      }),
    );
  }
}
