import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { config } from './common/config';

/**
 * Rotas que recebem imagem como data URL (logo até 200 KB e imagem do selo, ~270 KB em base64).
 * `/api/platform/tenants` cobre o cadastro e a edição do estabelecimento pela plataforma.
 */
const IMAGE_ROUTES = ['/api/admin/branding/logo', '/api/admin/branding/stamp-image', '/api/platform/tenants'];

/** Configuração compartilhada entre main.ts e os testes e2e. */
export function configureApp(app: NestExpressApplication) {
  // Atrás do Traefik (Dokploy) e do proxy do Next.js. Confiar em "qualquer proxy" (true) deixaria o cliente
  // forjar o próprio IP pelo X-Forwarded-For e driblar o limite de login e o PLATFORM_ALLOWED_IPS.
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  // A API só devolve JSON e imagens: CSP fechada. As páginas recebem os cabeçalhos pelo next.config.
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      frameguard: { action: 'deny' },
      hsts: config.cookieSecure ? { maxAge: 63072000, includeSubDomains: true } : false,
    }),
  );
  app.use(cookieParser());
  // O corpo é lido antes da autenticação: só as rotas de imagem aceitam até 512 KB; o resto (login e cadastro
  // inclusive) fica em 100 KB. Quem lê primeiro marca o corpo como lido, e o leitor geral não lê de novo.
  app.use(IMAGE_ROUTES, json({ limit: '512kb' }));
  app.useBodyParser('json', { limit: '100kb' });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
}
