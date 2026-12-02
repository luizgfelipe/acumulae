# Deploy na VPS com Dokploy

Resumo: o Dokploy clona o repositório do GitHub, roda `docker-compose.prod.yml` e o Traefik dele publica o serviço `web` em `https://acumulae.com.br` com certificado Let's Encrypt. A API e o banco ficam só na rede interna.

```
Internet ──HTTPS──▶ Traefik (Dokploy) ──▶ web:3000 (Next.js) ──/api/*──▶ api:3001 (NestJS) ──▶ postgres:5432
```

## 1. Repositório no GitHub

```bash
git remote add origin git@github.com:<seu-usuario>/acumulae.git
git push -u origin main
```

No Dokploy: **Settings → Git → GitHub** e autorize o acesso ao repositório (repositório privado funciona).

## 2. DNS

No Registro.br (ou no provedor de DNS do domínio), crie os registros apontando para o IP da VPS:

| Tipo | Nome | Valor |
|---|---|---|
| A | `@` (acumulae.com.br) | IP da VPS |
| A | `www` | IP da VPS (opcional) |

## 3. Criar o serviço

1. **Projects → Create Project** "Acumulae" → **Create Service → Compose**.
2. Provider: **GitHub**, repositório `acumulae`, branch `main`.
3. Compose Path: `./docker-compose.prod.yml`.
4. Aba **Environment**: cole as variáveis abaixo (gere os segredos com `openssl rand -base64 48`).

```env
PUBLIC_URL=https://acumulae.com.br
POSTGRES_USER=acumulae
POSTGRES_PASSWORD=<senha forte>
POSTGRES_DB=acumulae
JWT_SECRET=<segredo>
QR_SECRET=<segredo>
PLATFORM_API_KEY=<chave longa; usada pelo script de cadastro>
PLATFORM_ALLOWED_IPS=

SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<usuário SMTP>
SMTP_PASS=<senha SMTP>
MAIL_FROM=Acumulae <nao-responda@acumulae.com.br>

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
APPLE_ENABLED=false
```

> Atenção: **não troque `JWT_SECRET` nem `QR_SECRET` depois de entrar em produção.** Trocar o `JWT_SECRET` derruba as sessões, e trocar o `QR_SECRET` invalida os QRs abertos naquele momento.

5. Aba **Domains → Add Domain**: host `acumulae.com.br`, path `/`, **Service Name `web`**, **Container Port `3000`**, HTTPS ligado, certificado **Let's Encrypt**.
   Repita para `www.acumulae.com.br` (mesmo serviço `web`, porta `3000`, HTTPS com Let's Encrypt). O app redireciona `www` para o domínio principal com 308; sem o certificado do `www`, o navegador mostra "site não seguro" antes de o redirecionamento acontecer.
6. **Deploy**. Na primeira subida, a API aplica as migrations do banco sozinha.
7. Ative o **Auto Deploy** (webhook do GitHub) para publicar a cada push na branch.

Para conferir: `https://acumulae.com.br/api/health` deve responder `{"status":"ok"}`.

## 4. Cadastrar o primeiro estabelecimento

```bash
ACUMULAE_URL=https://acumulae.com.br PLATFORM_API_KEY=<chave> \
  ./scripts/create-tenant.sh scripts/examples/tenant-sushi-x.json
```

A resposta traz:
- `managerInviteUrl`: envie ao gestor (o link também vai por e-mail). Vale 72 h e só pode ser usado uma vez.
- `storeSignupQrUrl`: o link do QR do balcão. O gestor também imprime o QR em **Painel → Perfil**.

### Área da plataforma (painel visual)

Estabelecimentos, planos e as telas técnicas também ficam em `https://acumulae.com.br/plataforma`, para quem tem papel de plataforma (`ADMIN` ou `DEVELOPER`). O primeiro usuário é criado com a chave:

```bash
curl -X POST https://acumulae.com.br/api/platform/users \
  -H 'Content-Type: application/json' -H 'X-Platform-Key: <chave>' \
  -d '{"name": "Seu Nome", "email": "voce@exemplo.com", "role": "DEVELOPER"}'
```

A resposta traz `setPasswordUrl` (vale 72 h, uso único; também vai por e-mail). Defina a senha por ele e entre em `/plataforma`. Os demais usuários são criados na própria área, em **Usuários da plataforma**. Se todos os desenvolvedores perderem o acesso, a mesma chamada cria outro.

Outras operações da API da plataforma (com o header `X-Platform-Key`, ou pela sessão de um usuário da plataforma):

| Ação | Chamada |
|---|---|
| Listar estabelecimentos | `GET /api/platform/tenants` |
| Suspender / reativar | `POST /api/platform/tenants/{id}/suspend` · `/reactivate` |
| Nova unidade | `POST /api/platform/tenants/{id}/stores` |
| Novo convite de gestor | `POST /api/platform/tenants/{id}/invites` `{"email": "...", "role": "MANAGER"}` |
| Reconciliar saldos com o ledger | `POST /api/platform/reconcile` (acrescente `?fix=true` para corrigir) |
| Fila de envio do push | `GET /api/platform/push` (envios esperando, idade do mais antigo, resultado das últimas 24 h) |
| Usuários da plataforma | `GET /api/platform/users` · `POST /api/platform/users` · `PATCH /api/platform/users/{id}` `{"role": "ADMIN"}` (`null` tira o acesso) |
| Log de auditoria | `GET /api/platform/audit?page=1&pageSize=50` (`failed=true` só as recusadas; `targetId=<uuid>` de um estabelecimento) |

## 5. Login com Google (opcional)

1. No Google Cloud Console: **APIs & Services → Credentials → Create OAuth client ID → Web application**.
2. **Authorized redirect URI**: `https://acumulae.com.br/api/auth/oauth2/google/callback`.
3. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no Dokploy e faça redeploy. O botão aparece sozinho.

O login com Apple segue a mesma ideia (Service ID + chave `.p8`), com `APPLE_ENABLED=true`. Depende da assinatura do Apple Developer Program.

## 6. Backup do banco

O serviço `backup` do compose faz um `pg_dump` a cada 12 h (06:00 e 18:00 UTC, que são 03:00 e 15:00 em Brasília), cifra com a `BACKUP_PASSPHRASE` e envia para o Cloudflare R2. O dump vai direto para o R2, sem ocupar o disco da VPS, e os backups com mais de 30 dias são apagados. Cada app (país) tem o próprio banco e precisa do próprio backup.

### Configurar

1. No Cloudflare: **R2 → Create bucket**, um por app (por exemplo `acumulae-backup-br` e `acumulae-backup-pt`). Para o app de Portugal, escolha a jurisdição **European Union**, por causa do RGPD.
2. **R2 → Manage API tokens → Create API token**: permissão **Object Read & Write**, restrita ao bucket do app. Anote o Access Key ID e o Secret Access Key (o segredo só aparece uma vez).
3. Na aba **Environment** do app no Dokploy:

   | Variável | Valor |
   |---|---|
   | `R2_ENDPOINT` | `https://<ID_DA_CONTA>.r2.cloudflarestorage.com` (bucket na UE: `https://<ID_DA_CONTA>.eu.r2.cloudflarestorage.com`) |
   | `R2_BUCKET` | nome do bucket |
   | `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | do token |
   | `BACKUP_PASSPHRASE` | `openssl rand -base64 32` |

4. Redeploy. Depois, no terminal da VPS, faça o primeiro backup e confira que ele aparece:

   ```bash
   docker exec <container-backup> backup now
   docker exec <container-backup> backup list
   ```

**Guarde a `BACKUP_PASSPHRASE` fora da VPS** (gerenciador de senhas): sem ela nenhum backup abre. Guarde no mesmo lugar o `JWT_SECRET`, o `QR_SECRET` e as chaves VAPID, que não ficam no banco.

Ajustes opcionais: `BACKUP_INTERVAL_HOURS` (12), `BACKUP_OFFSET_HOURS` (6: deslocamento da meia-noite UTC), `BACKUP_KEEP_DAYS` (30), `BACKUP_PREFIX` (pasta dentro do bucket) e `BACKUP_PING_URL`. Esta última é chamada depois de cada backup que deu certo; aponte para um monitor do tipo "avise se parar de chegar" (por exemplo, healthchecks.io com período de 12 h) para saber quando o backup falhar. Sem ela, a falha só aparece no log do container.

### Restaurar

O restore apaga o conteúdo atual do banco e põe o backup no lugar, numa transação só (se falhar no meio, o banco fica como estava).

```bash
docker exec <container-backup> backup list
docker stop <container-api>
docker exec <container-backup> backup restore acumulae-AAAAMMDDTHHMMSSZ.dump.gpg --yes
docker start <container-api>
```

Numa VPS nova: suba o app com as mesmas variáveis (incluindo as do R2 e a `BACKUP_PASSPHRASE`), espere a API aplicar as migrations e rode o restore acima.

### Testar a restauração (uma vez por mês)

Backup que nunca foi restaurado não é garantia. No seu computador, com o Postgres de desenvolvimento no ar (`docker compose up -d postgres`):

```bash
docker build -t acumulae-backup apps/backup
docker run --rm --network acumulae-dev_default \
  -e PGHOST=postgres -e PGUSER=acumulae -e PGPASSWORD=acumulae -e PGDATABASE=acumulae \
  -e R2_ENDPOINT=... -e R2_BUCKET=... -e R2_ACCESS_KEY_ID=... -e R2_SECRET_ACCESS_KEY=... \
  -e BACKUP_PASSPHRASE=... \
  acumulae-backup restore acumulae-AAAAMMDDTHHMMSSZ.dump.gpg --yes
```

Depois suba a API local e rode `POST /api/platform/reconcile` para conferir os saldos.

### Custo

O plano gratuito do R2 inclui 10 GB de armazenamento por conta, somando todos os buckets, e não cobra download. Com 2 backups por dia guardados por 30 dias são 60 arquivos por app; com dois apps, cabe no gratuito enquanto cada backup tiver até uns 80 MB. Acompanhe o tamanho no `backup list`.

## Observações

- Segurança: a API manda os cabeçalhos do `helmet` (CSP fechada, sem frames) e as páginas recebem CSP, HSTS de 2 anos e `X-Frame-Options: DENY` pelo `next.config.ts`. O IP do cliente vem da última entrada do `X-Forwarded-For` (`TRUST_PROXY_HOPS=1`, o Traefik). Se colocar o Cloudflare com proxy ligado na frente, use `TRUST_PROXY_HOPS=2`.

- Os limites de tentativas (login, "Esqueci minha senha", cadastro, links com token; RN-13) ficam em memória: valem para **uma** instância da API e zeram quando ela reinicia. Para escalar horizontalmente, mova esses limites para o Redis.
- A câmera do caixa e a instalação da PWA exigem HTTPS, que o Traefik do Dokploy já fornece.
- O envio de push roda dentro da API e não precisa de configuração. Se `GET /api/platform/push` mostrar a fila crescendo (`queue.oldestPendingSeconds` subindo), aumente `PUSH_CONCURRENCY`. Para tirar o envio de dentro da API, defina `COMPOSE_PROFILES=worker` e `PUSH_LOOP=off` na aba Environment e faça redeploy: sobe o serviço `push-worker`. Esse caminho foi testado localmente, ainda não no Dokploy.
