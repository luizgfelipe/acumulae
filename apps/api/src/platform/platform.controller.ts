import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { CepService } from '../cep/cep.service';
import { SEGMENTS } from '../common/segments';
import { ZodPipe } from '../common/zod.pipe';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { PushService } from '../notifications/push.service';
import { PlatformAuditInterceptor } from './platform-audit.interceptor';
import { CurrentPlatform, PlatformGuard, PlatformPrincipal, PlatformRoles } from './platform.guard';
import { PlatformUsersService, auditQuerySchema, platformUserRoleSchema, platformUserSchema } from './platform-users.service';
import {
  PlatformService,
  createTenantSchema,
  inviteSchema,
  planCodeSchema,
  planSchema,
  storeInputSchema,
  updateTenantSchema,
} from './platform.service';

/**
 * API administrativa da plataforma (seção 5.10). Autenticada pela chave (X-Platform-Key) ou pela sessão de
 * um usuário com papel de plataforma. ADMIN e DEVELOPER gerenciam estabelecimentos e consultam os planos; criar ou
 * alterar plano e as rotas técnicas (marcadas com @PlatformRoles('DEVELOPER')) são só do DEVELOPER.
 */
@Controller('api/platform')
@UseGuards(PlatformGuard)
@UseInterceptors(PlatformAuditInterceptor)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly loyalty: LoyaltyService,
    private readonly push: PushService,
    private readonly users: PlatformUsersService,
    private readonly cep: CepService,
  ) {}

  /** Quem está chamando e com qual papel: a área da plataforma usa para montar o menu. */
  @Get('me')
  me(@CurrentPlatform() who: PlatformPrincipal) {
    return who;
  }

  /** Segmentos aceitos no cadastro do estabelecimento. */
  @Get('segments')
  segments() {
    return SEGMENTS.map((s) => ({ code: s.code, label: s.label, group: s.group }));
  }

  /** Endereço pelo CEP, para preencher o cadastro da unidade. */
  @Get('cep/:cep')
  lookupCep(@Param('cep') cep: string) {
    return this.cep.lookup(cep);
  }

  @Post('tenants')
  create(@Body(new ZodPipe(createTenantSchema)) body: z.infer<typeof createTenantSchema>) {
    return this.platform.createTenant(body);
  }

  /** Planos de contratação e o limite de programas ativos de cada um. */
  @Get('plans')
  plans() {
    return this.platform.listPlans();
  }

  /** Criar ou alterar plano vale na hora para todos os estabelecimentos que estão nele: só o DEVELOPER. O ADMIN só consulta. */
  @Put('plans/:code')
  @PlatformRoles('DEVELOPER')
  upsertPlan(@Param('code') code: string, @Body(new ZodPipe(planSchema)) body: z.infer<typeof planSchema>) {
    return this.platform.upsertPlan(planCodeSchema.parse(code), body);
  }

  @Get('tenants')
  list() {
    return this.platform.list();
  }

  @Get('tenants/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.get(id);
  }

  @Patch('tenants/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateTenantSchema)) body: z.infer<typeof updateTenantSchema>,
  ) {
    return this.platform.update(id, body);
  }

  @Post('tenants/:id/suspend')
  @HttpCode(200)
  suspend(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.setStatus(id, 'SUSPENDED');
  }

  @Post('tenants/:id/reactivate')
  @HttpCode(200)
  reactivate(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.setStatus(id, 'ACTIVE');
  }

  @Post('tenants/:id/stores')
  addStore(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(storeInputSchema)) body: z.infer<typeof storeInputSchema>,
  ) {
    return this.platform.addStore(id, body);
  }

  /** Fila de envio das notificações no celular: quanto está esperando e o resultado das últimas 24 h. */
  @Get('push')
  @PlatformRoles('DEVELOPER')
  pushStats() {
    return this.push.stats();
  }

  /** RN-72: confere os saldos em cache com a soma do ledger. `?fix=true` corrige divergências. */
  @Post('reconcile')
  @PlatformRoles('DEVELOPER')
  @HttpCode(200)
  reconcile(@Query('tenantId') tenantId?: string, @Query('fix') fix?: string) {
    return this.loyalty.reconcile({ tenantId: tenantId || undefined, fix: fix === 'true' });
  }

  // ───────────── Telas técnicas (só DEVELOPER) ─────────────

  /** Log de auditoria da plataforma (RN-96), do mais recente para o mais antigo. */
  @Get('audit')
  @PlatformRoles('DEVELOPER')
  audit(@Query(new ZodPipe(auditQuerySchema)) query: z.infer<typeof auditQuerySchema>) {
    return this.users.audit(query);
  }

  @Get('users')
  @PlatformRoles('DEVELOPER')
  listUsers() {
    return this.users.list();
  }

  /** Dá acesso à área da plataforma a um e-mail. Com a chave, é assim que nasce o primeiro DEVELOPER. */
  @Post('users')
  @PlatformRoles('DEVELOPER')
  grantUser(@Body(new ZodPipe(platformUserSchema)) body: z.infer<typeof platformUserSchema>) {
    return this.users.grant(body);
  }

  @Patch('users/:id')
  @PlatformRoles('DEVELOPER')
  setUserRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(platformUserRoleSchema)) body: z.infer<typeof platformUserRoleSchema>,
    @CurrentPlatform() who: PlatformPrincipal,
  ) {
    return this.users.setRole(id, body.role, who);
  }

  @Post('tenants/:id/invites')
  invite(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(inviteSchema)) body: z.infer<typeof inviteSchema>,
  ) {
    return this.platform.invite(id, body);
  }
}
