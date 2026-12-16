# Acumulae

Plataforma SaaS de fidelidade para food service: o cartão fidelidade de papel vira uma conta única do cliente, com programa próprio em cada estabelecimento.

- Especificação: [especificacao-mvp.md](especificacao-mvp.md)
- Decisões de implementação: [docs/decisoes.md](docs/decisoes.md)
- Deploy (VPS + Dokploy): [docs/deploy-dokploy.md](docs/deploy-dokploy.md)

## Estrutura

```
apps/api    API — NestJS 11 + Prisma 6 + PostgreSQL 16
apps/web    App web — Next.js 15 (PWA do cliente, /caixa, /painel e /plataforma)
scripts/    create-tenant.sh (cadastro de estabelecimento) e banco de teste
docs/       Deploy e decisões
docker-compose.yml       desenvolvimento local
docker-compose.prod.yml  produção (Dokploy)
```

## Rodando localmente

Requisito: Docker.

```bash
cp .env.example .env
docker compose up --build
```

| Serviço | URL |
|---|---|
| App (cliente) | http://localhost:3000 |
| Caixa | http://localhost:3000/caixa |
| Painel do gestor | http://localhost:3000/painel |
| Área da plataforma (equipe do Acumulaê) | http://localhost:3000/plataforma |
| API (health) | http://localhost:3000/api/health |
| E-mails de teste (Mailpit) | http://localhost:8025 |

### Primeiro estabelecimento

```bash
ACUMULAE_URL=http://localhost:3000 PLATFORM_API_KEY=troque-esta-chave-da-plataforma \
  ./scripts/create-tenant.sh scripts/examples/tenant-sushi-x.json
```

Para cadastrar pela tela, crie o primeiro usuário da área da plataforma com a mesma chave e defina a senha pelo link que volta na resposta (`setPasswordUrl`, também enviado ao Mailpit):

```bash
curl -X POST http://localhost:3000/api/platform/users \
  -H 'Content-Type: application/json' -H 'X-Platform-Key: troque-esta-chave-da-plataforma' \
  -d '{"name": "Seu Nome", "email": "voce@example.com", "role": "DEVELOPER"}'
```

Depois entre em `/plataforma`. Os próximos usuários (perfil `ADMIN` ou `DEVELOPER`) são criados lá, em **Usuários da plataforma**.

Abra o `managerInviteUrl` da resposta (o convite também chega no Mailpit), defina a senha do gestor e crie o programa de fidelidade em **Painel → Programas** (por selo, por valor gasto ou por pontos; no de pontos, cadastre também os produtos). A partir daí o caixa já funciona. O cliente entra pelo `storeSignupQrUrl` (`/e/sushi-x`) ou se cadastra na hora, pelo QR temporário gerado no caixa.

Para ver os indicadores de retorno do painel com dados (13 meses de visitas fictícias, plano Profissional), rode o script abaixo e entre em `/painel` com o gestor que ele mostra no final:

```bash
cd apps/api
DATABASE_URL=postgresql://acumulae:acumulae@localhost:5432/acumulae node ../../scripts/seed-demo-indicadores.cjs
```

> A câmera do caixa só funciona em `localhost` ou HTTPS. Para testar em um celular na rede local, use o campo "Digitar/colar o código manualmente" ou um túnel HTTPS.

## Desenvolvimento sem Docker (hot reload)

```bash
docker compose up -d postgres mailpit

# API
cd apps/api
npm install
DATABASE_URL=postgresql://acumulae:acumulae@localhost:5432/acumulae SMTP_HOST=localhost SMTP_PORT=1025 \
  PLATFORM_API_KEY=dev npx prisma migrate deploy && npm run start:dev

# Web (outro terminal)
cd apps/web
npm install
API_INTERNAL_URL=http://localhost:3001 npm run dev
```

## Testes

```bash
cd apps/api
npm test              # unitários (sem banco): regras puras, cálculo do crédito, QR, senha, limites
npm run test:cov      # unitários com cobertura (coverage/unit)

docker compose up -d postgres
npm run test:e2e      # integração contra o banco acumulae_test (criado pelo compose)
npm run test:all      # os dois
```

Os unitários ficam ao lado do código (`src/**/*.spec.ts`). Os de integração sobem a API inteira contra um PostgreSQL real e ficam em `test/`, um arquivo por área:

| Arquivo | Cobre |
|---|---|
| `acceptance.e2e-spec.ts` | Critérios de aceite da seção 14 |
| `auth.e2e-spec.ts` | Cadastro, login, sessão, senha, login social, funcionários (5.1, 5.2) |
| `loyalty.e2e-spec.ts` | Crédito, programas, resgate, estorno e reconciliação (5.3, 5.4, 5.7, 5.8) |
| `checkout.e2e-spec.ts` | QR temporário (5.5) |
| `admin.e2e-spec.ts` | Painel do gestor: indicadores, clientes, ledger, funcionários, unidades |
| `platform.e2e-spec.ts` | API da plataforma: cadastro, planos, suspensão, auditoria (5.10) |
| `platform-users.e2e-spec.ts` | Área da plataforma: papéis ADMIN e DEVELOPER, usuários, sessão recente e auditoria com autor |
| `customer.e2e-spec.ts` | Área do cliente, consentimento e exclusão de conta (7.1, 10, 6.8) |
| `notifications.e2e-spec.ts` | Notificações do cliente e avisos do estabelecimento |
| `push.e2e-spec.ts` | Notificações no celular (Web Push): ativar, enviar, remover aparelho, fila de envio (prioridade, prazo, nova tentativa) |

## Migrations

```bash
cd apps/api
# depois de alterar prisma/schema.prisma:
DATABASE_URL=postgresql://acumulae:acumulae@localhost:5432/acumulae npx prisma migrate dev --name <descricao>
```

Em produção, a API roda `prisma migrate deploy` ao subir.

## Países (Brasil e Portugal)

O mesmo código atende os dois países, cada um numa **instância própria** (banco de dados e domínio separados),
escolhida pela variável `REGION`:

| `REGION` | Domínio | Língua | Moeda | Telefone | Morada | Fuso |
|---|---|---|---|---|---|---|
| `BR` (padrão) | acumulae.com.br | pt-BR | R$ | +55 | CEP (consulta automática), UF | America/Sao_Paulo |
| `PT` | acumulae.com | pt-PT | € | +351 | código postal 0000-000, distrito | Europe/Lisbon |

- Na API ela é lida em tempo de execução (`apps/api/src/common/region.ts`); no web vira `NEXT_PUBLIC_REGION`
  no **build** (`apps/web/src/lib/region.ts`), então trocar de país exige refazer o deploy do web.
- Textos que mudam entre os países ficam juntos no código: `tr('texto pt-BR', 'texto pt-PT')`.
  Ao escrever um texto novo visível ao utilizador, escreva as duas variantes.
- Para subir Portugal no Dokploy: um segundo serviço Compose com este mesmo `docker-compose.prod.yml`,
  `REGION=PT`, `PUBLIC_URL=https://acumulae.com`, `MAIL_FROM`/`VAPID_SUBJECT` com o domínio .com e o
  `SALES_WHATSAPP` de Portugal.
- `SALES_WHATSAPP` (ex.: `+5547999990000`) é o WhatsApp comercial que recebe os pedidos de "Novos serviços"
  do painel, um por instância. Como o `REGION`, vira `NEXT_PUBLIC_SALES_WHATSAPP` no **build** do web: trocar
  exige refazer o deploy. Vazio, os pedidos vão por e-mail. No `npm run dev`, defina `NEXT_PUBLIC_SALES_WHATSAPP`
  em `apps/web/.env.local`.
- Os preços dos planos são os mesmos números nas duas instâncias (59,90 vira 59,90 €); ajuste com a API da plataforma.
- Os Termos e a Política de Privacidade em pt-PT (RGPD) são texto-base: revisar com assessoria jurídica antes de publicar.
