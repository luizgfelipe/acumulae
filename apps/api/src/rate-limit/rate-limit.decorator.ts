import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
  SetMetadata,
  UseInterceptors,
  applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Observable, catchError, throwError } from 'rxjs';
import { clientIp } from '../common/request';
import { LimitRule, RateLimitStore } from './rate-limit.store';

/**
 * Limite de uma rota. `all` conta toda chamada; `failure`, só as respostas 4xx (exceto 429).
 * A contagem é por IP, ou por estabelecimento com `by: 'tenant'` (rotas do painel: trocar de IP não zera o limite).
 */
export interface RouteLimit {
  rule: LimitRule;
  countOn: 'all' | 'failure';
  by?: 'ip' | 'tenant';
}

const ROUTE_LIMITS = 'acumulae:route-limits';

@Injectable()
export class RateLimitInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly store: RateLimitStore,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const limits = this.reflector.get<RouteLimit[]>(ROUTE_LIMITS, ctx.getHandler()) ?? [];
    const req = ctx.switchToHttp().getRequest<Request>();
    const ip = clientIp(req);
    // O interceptor roda depois dos guards: nas rotas do painel, `req.staff` já está preenchido.
    const keyOf = (l: RouteLimit) => (l.by === 'tenant' ? (req.staff?.context?.tenantId ?? ip) : ip);
    for (const l of limits) this.store.assert(l.rule, keyOf(l));
    for (const l of limits) if (l.countOn === 'all') this.store.hit(l.rule, keyOf(l));
    return next.handle().pipe(
      catchError((err: unknown) => {
        const status = err instanceof HttpException ? err.getStatus() : 500;
        if (status >= 400 && status < 500 && status !== 429) {
          for (const l of limits) if (l.countOn === 'failure') this.store.hit(l.rule, keyOf(l));
        }
        return throwError(() => err);
      }),
    );
  }
}

/** Aplica limites à rota (ver limits.ts). */
export const RateLimit = (...limits: RouteLimit[]) =>
  applyDecorators(SetMetadata(ROUTE_LIMITS, limits), UseInterceptors(RateLimitInterceptor));
