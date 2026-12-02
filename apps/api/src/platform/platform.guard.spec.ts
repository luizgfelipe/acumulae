import { ExecutionContext } from '@nestjs/common';
import { PlatformGuard } from './platform.guard';

/** RN-91 / RN-96: chave no header ou sessão com papel de plataforma; recusas auditadas. */
describe('PlatformGuard (RN-91)', () => {
  const audit = jest.fn(async (_: unknown) => ({}));
  const findSession = jest.fn(async (_: unknown): Promise<unknown> => null);
  const verifyAccess = jest.fn(async (_: string): Promise<unknown> => null);
  let roles: string[] | undefined;
  const guard = new PlatformGuard(
    { getAllAndOverride: () => roles } as never,
    { verifyAccess } as never,
    { platformAuditLog: { create: audit }, staffSession: { findUnique: findSession } } as never,
  );
  const env = { ...process.env };

  function ctx(headers: Record<string, string | undefined>, ip = '203.0.113.5', cookies: Record<string, string> = {}) {
    const req: Record<string, unknown> = {
      method: 'GET',
      path: '/api/platform/tenants',
      ip,
      headers,
      cookies,
      header: (name: string) => headers[name.toLowerCase()],
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => null,
      getClass: () => null,
    } as unknown as ExecutionContext;
    return { context, req };
  }

  const statusOf = async (p: Promise<unknown>) => {
    try {
      await p;
      return 200;
    } catch (e) {
      return (e as { getStatus(): number }).getStatus();
    }
  };
  const codeOf = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'OK';
    } catch (e) {
      return ((e as { getResponse(): { code: string } }).getResponse()).code;
    }
  };

  /** Sessão de funcionário válida, criada há `ageHours` horas. */
  function session(platformRole: string | null, ageHours = 1, over: Record<string, unknown> = {}) {
    verifyAccess.mockResolvedValue({ sub: 'u1', typ: 'staff', sid: 's1' });
    findSession.mockResolvedValue({
      id: 's1',
      staffUserId: 'u1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400_000),
      createdAt: new Date(Date.now() - ageHours * 3600_000),
      staffUser: { id: 'u1', name: 'Dev', status: 'ACTIVE', platformRole },
      ...over,
    });
    return ctx({}, '203.0.113.5', { acu_sat: 'token' });
  }

  beforeEach(() => {
    audit.mockClear();
    verifyAccess.mockReset().mockResolvedValue(null);
    findSession.mockReset().mockResolvedValue(null);
    roles = undefined;
    process.env.PLATFORM_API_KEY = 'chave-certa';
    process.env.PLATFORM_ALLOWED_IPS = '';
    delete process.env.PLATFORM_SESSION_HOURS;
  });

  afterAll(() => {
    process.env = env;
  });

  describe('chave da plataforma', () => {
    it('aceita a chave correta, com acesso de DEVELOPER', async () => {
      roles = ['DEVELOPER'];
      const { context, req } = ctx({ 'x-platform-key': 'chave-certa' });
      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(req.platform).toEqual({ via: 'key', role: 'DEVELOPER', userId: null, name: null });
      expect(audit).not.toHaveBeenCalled();
    });

    it.each([{}, { 'x-platform-key': '' }, { 'x-platform-key': 'chave-errada' }, { 'x-platform-key': 'chave-cert' }])(
      'recusa com 401: %p',
      async (headers) => {
        expect(await statusOf(guard.canActivate(ctx(headers).context))).toBe(401);
      },
    );

    it('sem chave configurada no servidor, nada passa', async () => {
      process.env.PLATFORM_API_KEY = '';
      expect(await statusOf(guard.canActivate(ctx({ 'x-platform-key': '' }).context))).toBe(401);
    });

    it('com lista de IPs, recusa IP de fora com 403', async () => {
      process.env.PLATFORM_ALLOWED_IPS = '198.51.100.1, 203.0.113.5';
      await expect(guard.canActivate(ctx({ 'x-platform-key': 'chave-certa' }, '::ffff:203.0.113.5').context)).resolves.toBe(true);
      expect(await statusOf(guard.canActivate(ctx({ 'x-platform-key': 'chave-certa' }, '192.0.2.9').context))).toBe(403);
    });

    it('chave errada não cai para a sessão, mesmo com um usuário de plataforma logado', async () => {
      const { context } = session('DEVELOPER');
      const withKey = ctx({ 'x-platform-key': 'errada' }, '203.0.113.5', { acu_sat: 'token' });
      expect(await codeOf(guard.canActivate(withKey.context))).toBe('INVALID_PLATFORM_KEY');
      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('registra as tentativas recusadas no log de auditoria (RN-96)', async () => {
      await statusOf(guard.canActivate(ctx({ 'x-platform-key': 'errada' }, '192.0.2.9').context));
      expect(audit).toHaveBeenCalledWith({
        data: { action: 'GET /api/platform/tenants [recusado]', statusCode: 401, sourceIp: '192.0.2.9' },
      });
    });
  });

  describe('sessão de usuário da plataforma', () => {
    it('ADMIN e DEVELOPER entram nas rotas comuns', async () => {
      for (const role of ['ADMIN', 'DEVELOPER']) {
        const { context, req } = session(role);
        await expect(guard.canActivate(context)).resolves.toBe(true);
        expect(req.platform).toEqual({ via: 'session', role, userId: 'u1', name: 'Dev' });
      }
    });

    it('rota técnica: DEVELOPER entra, ADMIN recebe 403 e a recusa fica no log com o autor', async () => {
      roles = ['DEVELOPER'];
      await expect(guard.canActivate(session('DEVELOPER').context)).resolves.toBe(true);
      expect(await codeOf(guard.canActivate(session('ADMIN').context))).toBe('PLATFORM_ROLE_REQUIRED');
      expect(audit).toHaveBeenCalledWith({
        data: { action: 'GET /api/platform/tenants [recusado]', statusCode: 403, sourceIp: '203.0.113.5', staffUserId: 'u1' },
      });
    });

    it('funcionário sem papel de plataforma recebe 403, e a tentativa fica no log', async () => {
      expect(await codeOf(guard.canActivate(session(null).context))).toBe('NOT_PLATFORM_USER');
      expect(audit).toHaveBeenCalledTimes(1);
    });

    it('visitante sem sessão, ou com a sessão vencida, recebe 401 sem encher o log', async () => {
      expect(await statusOf(guard.canActivate(ctx({}).context))).toBe(401);
      expect(await codeOf(guard.canActivate(session('ADMIN', 13).context))).toBe('PLATFORM_REAUTH');
      expect(audit).not.toHaveBeenCalled();
    });

    it('sessão antiga pede login de novo; o prazo vem de PLATFORM_SESSION_HOURS', async () => {
      expect(await codeOf(guard.canActivate(session('ADMIN', 13).context))).toBe('PLATFORM_REAUTH');
      await expect(guard.canActivate(session('ADMIN', 11).context)).resolves.toBe(true);
      process.env.PLATFORM_SESSION_HOURS = '2';
      expect(await codeOf(guard.canActivate(session('ADMIN', 3).context))).toBe('PLATFORM_REAUTH');
    });

    it('sessão revogada, vencida, de outro usuário ou de usuário inativo não passa', async () => {
      expect(await statusOf(guard.canActivate(session('ADMIN', 1, { revokedAt: new Date() }).context))).toBe(401);
      expect(await statusOf(guard.canActivate(session('ADMIN', 1, { expiresAt: new Date(Date.now() - 1000) }).context))).toBe(401);
      expect(await statusOf(guard.canActivate(session('ADMIN', 1, { staffUserId: 'outro' }).context))).toBe(401);
      const inactive = session('ADMIN', 1, { staffUser: { id: 'u1', name: 'Dev', status: 'INACTIVE', platformRole: 'ADMIN' } });
      expect(await statusOf(guard.canActivate(inactive.context))).toBe(401);
    });

    it('token de cliente não vale', async () => {
      const { context } = session('DEVELOPER');
      verifyAccess.mockResolvedValue({ sub: 'u1', typ: 'customer', sid: 's1' });
      expect(await statusOf(guard.canActivate(context))).toBe(401);
    });
  });
});
