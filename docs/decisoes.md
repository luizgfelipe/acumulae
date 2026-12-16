# Decisões tomadas na implementação do MVP

Complementa a [especificação](../especificacao-mvp.md). Registra o que foi definido durante o desenvolvimento.

## Stack

| Camada | Escolha |
|---|---|
| API | NestJS 11 + Prisma 6 + PostgreSQL 16, validação com zod |
| Web | Next.js 15 (App Router, `output: standalone`) + Tailwind 4, um único app com as áreas `/` (cliente), `/caixa` e `/painel` |
| Integração | O Next repassa `/api/*` para a API: um domínio só, sem CORS, cookies httpOnly no mesmo site |
| Deploy | Docker Compose no Dokploy (ver [deploy-dokploy.md](deploy-dokploy.md)) |

## Itens em aberto da especificação (seguindo as sugestões)

- **Q-01**: o selo vale na rede inteira (`scope = TENANT`). O campo `STORE` existe, mas ainda não é aplicado.
- **Q-02**: o caixa orienta "cada um no seu cadastro". O limite por lançamento (padrão 20) evita abuso.
- **Q-03**: o app mostra só os estabelecimentos com vínculo.
- **Q-04**: o vínculo é criado já na entrada pelo QR do balcão (0/meta).
- **Q-05**: no MVP só vale a restrição por dia da semana. `stamp_validity_days` e `rewards.expires_at` existem, mas não há job de expiração (proposta em "Pendências conhecidas").

## Ledger

- Cada movimentação tem duas colunas: `quantity` (variação de **selos**) e `rewards_delta` (variação de **recompensas disponíveis**). O saldo é `Σ quantity` e as recompensas disponíveis são `Σ rewards_delta`.
- `RECOMPENSA_LIBERADA` converte `meta` selos em 1 recompensa (`quantity = -meta`, `rewards_delta = +1`).
- O tipo **`RECOMPENSA_CANCELADA`** foi acrescentado: é usado quando o estorno de um consumo cancela uma recompensa ainda não resgatada.
- **Estorno de consumo que liberou recompensa**: se a recompensa ainda está disponível, ela é cancelada e os selos voltam. Se já foi resgatada, o estorno é **bloqueado** até o gestor estornar o resgate.
- Cada recompensa guarda `stamps_cost` (a meta vigente quando foi liberada), então mudar a meta não afeta recompensas antigas (RN-24).
- O lançamento trava a linha da membership (`SELECT ... FOR UPDATE`) e usa chave de idempotência única por tenant.

## QR

- **QR pessoal**: `AC1.{customerId}.{período}.{hmac}`, gerado pelo servidor a cada 30 s, com 5 s de tolerância. Ao ler o QR, o caixa recebe um `customerRef` assinado. Para resgatar, ele precisa ter origem `QR_PESSOAL` e menos de 2 minutos.
- **QR temporário**: token base62 de 22 caracteres (cerca de 131 bits). Só o hash SHA-256 fica no banco, e o uso é atômico com `UPDATE ... WHERE used_at IS NULL`.

## Sessão

- O access token é um JWT de 15 min no cookie `acu_at`. O refresh token é opaco, rotativo, dura 180 dias e fica no cookie `acu_rt` (path `/api/auth`).
- O refresh anterior continua aceito por 60 s, para duas abas que renovam ao mesmo tempo. Se for reutilizado depois disso, a sessão é revogada.
- Os funcionários usam cookies separados (`acu_sat`/`acu_srt`), e o estabelecimento/unidade escolhido fica gravado na sessão.

## Funcionalidades além do esboço da especificação

- Login, refresh e recuperação de senha de funcionários (`/api/staff/auth/*`), que não estavam listados.
- `POST /api/me/memberships` (entrar pelo QR do balcão) e `GET /api/public/tenants/{slug}`.
- `POST /api/platform/reconcile` para conferir o ledger.
- Troca de senha do cliente; quem entrou só com login social pode criar uma senha.

## Pendências conhecidas (próximos passos)

- Restante da personalização visual (fundo, selos, temas), previsto para a Fase 2.
- **Expiração de selos e recompensas (Q-05)** — avaliada em 21/11/2026, fica como próxima tarefa. Já existem `loyalty_programs.stamp_validity_days`, `rewards.expires_at` e o tipo de ledger `EXPIRACAO`; falta a regra, o job, as telas e os avisos. Proposta:
  - **Opcional por programa, desligada por padrão.** O gestor liga em Programas e escolhe o prazo (30, 60, 90 ou 180 dias).
  - **Por inatividade, não selo a selo:** os selos vencem se o cliente ficar X dias sem visitar; cada visita renova o prazo do cartão inteiro.
  - **Avisos antes de vencer** (notificação no app e push, ex.: 7 dias antes e na véspera). É o aviso que traz o cliente de volta, não o selo sumir.
  - **Prazo visível** no cartão do app ("Selos válidos até 15/12"), na página do QR do balcão e no caixa; a expiração entra no histórico.
  - **Recompensa liberada com prazo próprio** (opcional, ex.: 30 dias), também com aviso.
  - **Sem efeito retroativo:** ao ligar, o prazo começa a contar a partir daquele dia para todos.
  - A decidir: por inatividade (recomendado) ou por selo; se a recompensa liberada também expira.
- Limites de tentativas (RN-13) em Redis, caso a API rode em mais de uma instância.
- Correção de telefone e mesclagem de contas pelo admin da plataforma (suporte).
- Revisão jurídica dos Termos de Uso e da Política de Privacidade.
- **Origem do cadastro: canal e usos no painel** — a unidade de entrada já é gravada (ver "Unidade de cadastro" abaixo). Falta:
  - o canal (cartaz impresso × link/imagem nas redes, ex.: `?origem=link`);
  - "cadastros pelo QR" por unidade no painel da Rede (qual cartaz funciona), que hoje ainda atribui o cliente novo à unidade do **primeiro selo**;
  - o filtro **"Cadastrados que nunca voltaram"** (cartão sem nenhum selo) em Relatórios, com envio de notificação como os demais filtros.
  - O filtro "nunca voltaram" serve para todos os planos com relatórios, mesmo com uma unidade, e pode ser feito antes do resto.
- **Exportação de clientes em streaming** — avaliada em 03/12/2026. Hoje `exportCustomers` (`apps/api/src/admin/reports.service.ts`) busca todos os cartões de uma vez, monta o CSV inteiro em memória e, com filtro, passa a lista de ids num `IN (...)`. Não incomoda até uns 10 mil cartões (estimativa pelo código, sem medição); a partir de dezenas de milhares pesa em memória, segura a API por instantes e o `IN` esbarra no limite de ~32 mil parâmetros do Postgres. Proposta:
  - **Ler em lotes com cursor** (ex.: 2 mil por vez) e escrever direto na resposta: memória constante, a API não trava e o download começa na hora. O botão do painel não muda.
  - **Filtro como subconsulta** na mesma query, sem a lista de ids.
  - **Background com aviso por e-mail só se precisar** (centenas de milhares de cartões, ou exportação com o histórico de lançamentos). Daria para seguir o modelo da fila de push (`FOR UPDATE SKIP LOCKED`, `worker.ts`). Nesse caso, mandar **link que expira e exige login no painel**, nunca o CSV em anexo (dados pessoais, LGPD), e tratar a falha de envio, que hoje o `MailService` só registra no log.

## Revisões após o primeiro uso (19/11/2026)

- **Resgate manual (RN-52/RN-61 revisadas):** o resgate passou a funcionar também com o cliente encontrado pelo telefone. Com o cliente identificado, o caixa mostra **"Utilizar recompensa disponível"**, e o atendente escolhe quantas recompensas usar e confirma. Cada recompensa usada gera uma movimentação `RESGATE` com a origem (`QR_PESSOAL` ou `TELEFONE`). *Contrapartida:* quem souber o telefone de outra pessoa pode tentar usar a recompensa dela; a mitigação é o atendente conferir o nome, e o gestor pode estornar.
- **Resgate fica com o caixa (21/11/2026):** o resgate é sempre feito pelo atendente, lendo o QR pessoal do cliente ou buscando pelo telefone. O QR temporário do caixa (lido pelo cliente) continua servindo só para lançar selos. Risco do telefone considerado baixo: é difícil alguém saber se outra pessoa tem recompensa disponível. Os textos do app dizem "mostre seu QR ou informe seu telefone no caixa".
- **Logo enviado pelo gestor:** guardado no banco (`tenant_branding.logo_data`, `bytea`) em vez de URL. O navegador recorta o logo num quadrado de 256 px e o envia como data URL. A API aceita PNG, JPG ou WebP de até 200 KB e confere a assinatura do arquivo; SVG é recusado. O que fica guardado nunca são os bytes enviados: a API decodifica a imagem, reduz para caber em 256 px e grava de novo (`sharp`), o que descarta metadados (EXIF), bytes escondidos depois da imagem e arquivos corrompidos. Imagens com mais de 4096 px de lado são recusadas antes de decodificar (bomba de descompressão). O envio de logo e de imagem do selo é limitado a 20 por estabelecimento por hora, e só essas rotas (e as de estabelecimento da plataforma) aceitam corpo de até 512 KB; as demais ficam em 100 KB. O logo é servido em `GET /api/public/tenants/{slug}/logo?v={versão}` com cache longo. Quando a demanda crescer, dá para mover para um storage S3 sem mudar o frontend, porque o `logoUrl` continua sendo só uma URL.
- **Uma unidade por estabelecimento no MVP:** a aba Unidades saiu do painel. A nova aba **Perfil** reúne logo, cor, nome e endereço da unidade e o QR do balcão. O atendente convidado recebe automaticamente a única unidade. A API de unidades continua existindo para quando houver redes com várias lojas.

## Programas e planos (19/11/2026)

- **Planos de contratação:** a tabela `plans` (`code`, `name`, `max_active_programs`) é referenciada por `tenants.plan`. A migration cria o `PILOTO` com limite 1. Para criar ou alterar planos, use `PUT /api/platform/plans/{CODE}` com `{"name": "...", "maxActivePrograms": N}`; para trocar o plano de um estabelecimento, `PATCH /api/platform/tenants/{id}` com `{"plan": "CODE"}`. Reduzir o limite não desativa programas já ativos, só impede ativar novos.
- **Vários programas:** a chave do cartão passou de `(tenant, cliente)` para `(programa, cliente)`. Com mais de um programa ativo, o caixa escolhe o programa no lançamento, no resgate e no QR temporário. Com um só, nada muda para o atendente.
- **Consentimento de marketing:** continua sendo por estabelecimento. Aceitar ou recusar atualiza todos os cartões do cliente naquele estabelecimento, e cartões novos herdam a escolha.
- **Excedente:** configurável por programa (ver RN-37 na especificação). Num lançamento grande que passe de 2× a meta, o cliente ganha todas as recompensas completas e só o resto é descartado.

## Cores e modelo do cartão (19/11/2026)

- **Cor secundária e modelo do cartão:** `tenant_branding` ganhou `secondary_color` (opcional) e `card_style` (`CLASSICO`, `DEGRADE` ou `MOLDURA`, padrão `CLASSICO`). O gestor escolhe as duas cores e o modelo na aba **Perfil** do painel, com miniaturas dos três modelos; a plataforma também aceita os campos no `branding` do cadastro e da edição do estabelecimento.
  - **Clássico:** topo na principal; selos cheios, barra de progresso e botões na secundária.
  - **Degradê:** topo em degradê da principal para a secundária; selos e barra na principal.
  - **Moldura:** topo, selos e barra na principal; borda do cartão na secundária.
- **Sem secundária, nada muda:** com `secondary_color` nulo, a principal faz os dois papéis e os três modelos ficam iguais ao visual anterior. A cor do texto continua seguindo o mesmo limiar de luminância de antes; no degradê, vale a média das duas pontas.
- **Contraste:** os selos e a barra ficam sobre fundo branco. O painel avisa (sem bloquear) quando a cor deles tem contraste menor que 3:1 com o branco, e o ✓ do selo cheio troca para escuro sobre cores claras.

## Selo e convite de instalação (19/11/2026)

- **Ícone do selo:** cada estabelecimento escolhe, na aba Perfil, o ícone que aparece nos selos cheios (`tenant_branding.stamp_icon`, padrão `check`). O catálogo tem 15 ícones do lucide, em ordem fixa (`apps/api/src/common/stamps.ts`, espelhado em `apps/web/src/lib/stamp-icons.tsx`): os 5 primeiros (visto, estrela, coração, café, talheres) são do plano básico, e os outros 10 vêm nos planos acima.
- **Imagem própria do selo:** substitui o ícone. PNG, JPG ou WebP, reduzida a 128 px no navegador, até 64 KB, reprocessada pela API e guardada no banco como o logo, e servida em `GET /api/public/tenants/{slug}/stamp?v={versão}`.
- **Limites por plano:** `plans.max_stamp_icons` (quantos ícones do catálogo ficam liberados, os primeiros N; padrão 5) e `plans.custom_stamp_image` (padrão `false`), definidos em `PUT /api/platform/plans/{CODE}`. O `PILOTO` libera os 15 ícones e a imagem, como o Profissional. Fora do plano vigente, o ícone e a imagem deixam de aparecer (o selo volta ao ✓), mas ficam guardados e voltam num upgrade (ver "Planos e limites" abaixo).
- **Convite para instalar o app:** aparece só no celular e nunca com o app já instalado. Abre logo depois do cadastro (inclusive pelo login social), a cada selo ganho pelo QR temporário e como faixa na tela de cartões, que volta 3 dias depois de fechada. No Android o botão abre a instalação nativa (`beforeinstallprompt`); no iPhone, onde a Apple não permite isso, o convite mostra o passo a passo do Safari.

## Planos e limites (20/11/2026)

- **Grade:** semeada pelas migrations `20261120090000_plans_grid` e `20261121090000_pilot_professional`, com os ajustes de `20261129100000_professional_staff_limit`, `20261130090000_essential_plan_limits`, `20261130100000_extra_store_prices` e `20261130110000_announcements_per_store` (os mesmos valores estão em `apps/api/src/plans/plans.ts`, usados pelos testes). Preços só informativos: a cobrança, o plano anual (2 meses grátis) e o kit de balcão ficam fora do sistema.

  | | PILOTO | ESSENCIAL | PROFISSIONAL | REDE |
  |---|---|---|---|---|
  | Preço/mês | personalizado (1 mês) | R$ 59,90 | R$ 79,90 | R$ 199,90 |
  | Programas ativos | 3 | 1 | 3 | ilimitado |
  | Unidades inclusas / extra | 1 / R$ 59,90 | 1 / — | 1 / R$ 59,90 | 3 / R$ 49,90 |
  | Funcionários | 5 | 2 (gestor + 1) | 5 | ilimitado |
  | Ícones de selo / imagem própria | 15 / sim | 5 / não | 15 / sim | 15 / sim |
  | Modelos de cartão (cor secundária em todos) | 8 | 3 | 8 | 8 |
  | Relatórios e CSV | sim | não | sim | sim |
  | Indicadores de retorno (variação mensal e gráficos) | sim | não | sim | sim |
  | Painel da rede | não | não | não | sim |
  | Notificações aos clientes por mês, por unidade | 5 | 1 | 5 | 8 (24 com as 3 inclusas) |
  | Suporte | WhatsApp | e-mail | WhatsApp | WhatsApp prioritário |

  O Essencial fica de propósito R$ 20 abaixo do Profissional, mas com bem menos (1 programa, gestor + 1 funcionário, 1 notificação por mês), para o Profissional parecer o melhor negócio (estratégia do "chamariz"; até 27/11/2026 era R$ 69,90 com 3 funcionários e 2 notificações).
- **Comparar planos em Meu plano** (`GET /api/admin/plans`): cards com preço, limites e recursos de cada plano, do mais barato ao mais caro, o atual em destaque e, nos outros, em verde o que têm a mais. Aparecem os planos com `plans.listed = true` e sempre o contratado; o Piloto vem com `listed = false` (só quem está nele o vê). A plataforma muda com `listed` em `PUT /api/platform/plans/{CODE}`. Trocar de plano continua pelo suporte.
- **Profissional como "Mais escolhido" (03/12/2026):** na comparação, o Profissional leva o selo "Mais escolhido" e o visual de destaque, reforçando a estratégia do chamariz. O selo é fixo no código (`FEATURED_PLAN` em `apps/web/src/components/plan-compare.tsx`), não vem de dados de contratação, e aparece para todos, inclusive quem já está no Profissional ou na Rede. Cada plano que não é o atual tem o botão "Quero o {plano}", que abre o e-mail para o suporte com o assunto preenchido.
- **Validade:** `tenants.plan_expires_at` (opcional). Depois dela vale o ESSENCIAL até a plataforma trocar o plano ou desativar o estabelecimento; o painel avisa 7 dias antes e mostra o plano vencido. Os pilotos ficam no `PILOTO` (mesmos recursos do Profissional) por 1 mês, com valor personalizado cobrado à parte (o painel mostra "Valor personalizado"; até 24/11/2026 eram 3 meses grátis, e quem já estava no piloto manteve a validade): criar o estabelecimento no PILOTO ou trocar para ele sem informar `planExpiresAt` define a validade para o fim do dia, daqui a 1 mês (`null` explícito deixa sem validade); sair do PILOTO sem informar a validade a descarta. Ao vencer, o piloto cai para o Essencial e vê no painel o que perdeu, o que ajuda a converter. A migration deu aos pilotos já cadastrados 3 meses a partir da data de cadastro.
- **Unidades extras:** `tenants.extra_stores` soma às inclusas no plano (não valem com o plano vencido). O Profissional (e o Piloto) vende unidades uma a uma, a R$ 59,90 cada; a Rede inclui 3 e cobra R$ 49,90 por adicional (até 27/11/2026 a adicional era R$ 39,90 no Profissional). A unidade adicional do Profissional é de propósito mais cara que a da Rede: com 3 unidades o Profissional sai R$ 199,70, praticamente o preço da Rede (R$ 199,90), que tem bem mais recursos.
- **Recomendação da Rede a partir de 3 unidades:** quando o plano vigente não tem o painel da rede (Profissional, Piloto) e o estabelecimento precisa de pelo menos as unidades inclusas no plano de rede listado mais barato (3 na Rede), o painel recomenda esse plano. "Precisa" = as unidades contratadas ou, com todas em uso, uma a mais (ex.: Profissional com 2 de 2 unidades). A recomendação vem em `GET /api/admin/plan` (`recommendation`, `null` sem recomendação), aparece em Meu plano e em Unidades, e entra na mensagem de `STORE_LIMIT_REACHED` (com `details.recommendedPlan`). Com o plano vencido não aparece (vale o aviso de renovação). A troca de plano continua pelo suporte.
- **Clientes ativos (24/11/2026):** os planos não limitam mais a quantidade de clientes (a coluna `plans.max_active_customers` foi removida). "Clientes ativos" (visita nos últimos 90 dias) continua só como indicador no painel da rede.
- **Funcionários:** contam gestores e atendentes ativos e os convites pendentes (um por e-mail).
- **Downgrade ou vencimento:** limites de quantidade (programas, unidades, funcionários) só bloqueiam criar, ativar, convidar ou reativar além do limite; nada é desativado. Recursos visuais fora do plano (modelo extra de cartão, ícones além dos liberados, imagem do selo) deixam de aparecer para o cliente, mas ficam guardados e voltam num upgrade.
- **Relatórios (Profissional e Rede; desde 03/12/2026 sem tela própria, ver "Notificações e relatórios numa tela só"):** aniversariantes do mês, inativos há 30/60/90 dias e por funcionário (lançamentos, % pelo telefone, créditos estornados e resgates; destaca quem usa o telefone 2× acima da média da equipe, com pelo menos 5 lançamentos). O CSV de clientes traz todos os clientes do estabelecimento que aceitaram os Termos de Uso atuais (ver "Versão dos Termos de Uso"), com a coluna "Aceita promoções" para saber a quem mandar ofertas; protege as células contra fórmulas e registra no log quem exportou.
- **Painel da rede (Rede):** compara as unidades no mês (visitas, selos, clientes novos pelo primeiro selo na unidade, resgates) e os clientes ativos de cada uma; o total de clientes ativos conta uma vez quem frequenta mais de uma unidade.
- **Como a plataforma administra:** `PUT /api/platform/plans/{CODE}` altera preços, limites (`null` = ilimitado) e recursos; `PATCH /api/platform/tenants/{id}` com `plan`, `planExpiresAt` (data, vale até o fim do dia, ou `null`) e `extraStores`.
- **Suporte (24/11/2026):** o contato do suporte é o mesmo e-mail do comercial (`apps/web/src/lib/contact.ts`). Aparece no menu do painel, em Meu plano, na comparação de planos e no aviso de estabelecimento suspenso.
- **Unidade de cadastro (27/11/2026):** o cartão guarda a unidade em que o cliente entrou (`memberships.signup_store_id`):
  - pelo QR do balcão, a unidade do `?u=` (`store` em `POST /api/me/memberships`), mantida no cadastro e no login; sem `?u=` (ou com unidade desconhecida ou inativa), a única unidade ativa, se houver só uma;
  - pelo caixa (cartão criado no primeiro lançamento), a unidade do lançamento;
  - o cartão de um programa novo herda a unidade dos outros cartões do cliente no mesmo estabelecimento; um cartão sem unidade é preenchido na próxima entrada pelo QR de uma unidade, e a primeira unidade gravada não muda depois;
  - a migration preencheu os cartões existentes com a unidade do primeiro lançamento e, sem lançamento, com a única unidade do estabelecimento.
- **Pendente:** o canal de entrada (cartaz × redes sociais) e os usos da unidade de cadastro no painel da Rede (ver "Pendências conhecidas").

## Endereço pelo CEP e segmento (22/11/2026)

- **Endereço estruturado:** cada unidade guarda CEP, rua, número (vazio = S/N), complemento, bairro, cidade e UF; `stores.address` continua com a linha pronta ("Rua X, 123 - Bairro, Cidade/UF"), montada pela API, para quem só exibe. A API da plataforma ainda aceita `address` em texto livre (fica sem cidade/UF e não entra no filtro do guia); o painel só grava o formato estruturado. Endereços antigos em texto aparecem no painel como aviso até o gestor informar o CEP.
- **Busca do CEP:** `GET /api/admin/cep/{cep}` (só gestor). A API oficial dos Correios exige contrato, então usamos a BrasilAPI (que consulta os Correios e outras bases) com o ViaCEP de reserva; 3 s de timeout por serviço e cache em memória de 7 dias (inclusive para CEP inexistente). Fora do ar → 503 `CEP_UNAVAILABLE` e o gestor preenche à mão. A busca passa pela nossa API para não depender de CORS e poder trocar de serviço sem mexer no app.
- **Cidade e UF vindas do CEP ficam travadas** no formulário, para o guia não ter "Joinville", "joinville" e "Joinvile" como cidades diferentes. Só ficam livres quando o CEP não é encontrado.
- **Segmento:** um por estabelecimento (`tenants.segment`), escolhido no Perfil do painel ou definido pela plataforma (`segment` em `POST/PATCH /api/platform/tenants`). A lista fica em `apps/api/src/common/segments.ts` (código fixo, rótulo e grupo editáveis) e o painel a recebe pela API.
- **Guia de estabelecimentos (próximo passo):** o app vai listar por UF, cidade e segmento usando o índice `stores (state, city)`. Regras já decididas:
  - Aparecer no guia é autorização do estabelecimento, **ligada por padrão** (`tenants.show_in_directory`): o gestor desliga em Perfil → "Aparecer no guia do app"; a plataforma também pode mudar (`showInDirectory` em `POST/PATCH /api/platform/tenants`).
  - Só aparece **enquanto o estabelecimento estiver ativo** (`tenants.status = ACTIVE`): suspenso sai do guia na hora e volta ao ser reativado, sem mexer na autorização. Dentro dele, só as unidades ativas e com cidade/UF (endereço pelo CEP).


## WhatsApp do estabelecimento e novos serviços (01/12/2026)

- **Botão "Falar no WhatsApp" no cartão do cliente:** o gestor informa o WhatsApp de atendimento em Perfil → Dados (`whatsapp` em `PUT /api/admin/profile`; vazio ou `null` remove). Fica em `tenants.whatsapp`, em E.164, e número inválido é recusado (`INVALID_WHATSAPP`). O detalhe do cartão (`GET /api/me/memberships/{id}`) devolve `tenant.whatsapp`, e o app abre `wa.me` com uma mensagem pronta ("Sou cliente do … e vim pelo Acumulaê"). Sem número, ou com o estabelecimento suspenso, o botão não aparece.
- **Um número por estabelecimento,** não por unidade: redes com um WhatsApp por loja ficam para depois (o cartão vale na rede inteira).
- **Novos serviços no painel** (`/painel/servicos`, botão em destaque no menu e resumo no fim de Indicadores): mostra cinco novidades que **ainda não existem** (catálogo e cardápio online, automações de retorno, campanhas pelo WhatsApp, avaliações no Google e o guia de estabelecimentos do app), marcados como "Em breve". Desde 03/12/2026 cada serviço é um card resumido (ícone, título e uma linha) que abre um modal com a descrição, os pontos, para quem serve e "Tenho interesse"; os atalhos de Indicadores (`/painel/servicos#catalogo` etc.) já abrem o modal do serviço. A lista fica em `apps/web/src/lib/services.ts`. O botão "Tenho interesse" abre o WhatsApp comercial do Acumulaê (variável `SALES_WHATSAPP` do deploy, uma por instância, fixada no build do web; ver o README) com o nome do estabelecimento e do serviço na mensagem; "Quero um upgrade" e "Sugerir um serviço" vão para o mesmo número. Sem `SALES_WHATSAPP`, os pedidos vão por e-mail com o mesmo texto.
- **Como medimos a procura:** pelas mensagens recebidas, que já dizem o serviço. Cliques que não viram mensagem não são contados (não há registro no servidor).

## Leitor de QR no app do cliente (20/11/2026)

- **Ler QR** (`/ler`, na barra de baixo e ao lado de "Meu QR" na tela de cartões): o cliente lê pela câmera do app o QR do balcão (`/e/{slug}`) ou o QR temporário do caixa (`/c/{token}`), sem precisar abrir a câmera do celular. O app só aproveita o caminho do link (nunca o domínio), então um QR de outro site é recusado em vez de virar redirecionamento. Se o cliente ler um QR pessoal (`AC1.`), o app avisa que é o QR de um cliente.

## Notificações no app do cliente (20/11/2026)

- **Sino no cabeçalho** com o número de não lidas e a tela `/notificacoes`. Sem WhatsApp ou e-mail; no celular, só para quem ativar o push (seção abaixo). O app confere as não lidas ao abrir, ao trocar de tela, ao voltar para o app e a cada minuto.
- **Automáticas** (tabela `notifications`), criadas na mesma transação da movimentação, então um replay pela chave de idempotência não duplica e um lançamento que falha não deixa notificação:
  - selos recebidos, com quanto falta para a recompensa;
  - recompensa liberada (quando o lançamento completa o cartão, vai só esta, não a dos selos);
  - recompensa resgatada;
  - estorno de consumo (com as recompensas canceladas e o saldo) e de resgate.
- **Notificações do estabelecimento** (painel → Notificações, chamadas de "avisos" no código e na tabela `announcements`; `POST /api/admin/announcements`, só gestor): título (até 80) e mensagem (até 500). Vão **só para quem aceitou promoções** daquele estabelecimento (consentimento da seção 10) e com conta ativa, uma notificação por cliente mesmo com 2 cartões no lugar. Sem ninguém para receber, o envio é recusado e não gasta o limite.
- **Paginação no servidor:** Clientes, Movimentações, Relatórios → Aniversariantes e Inativos (25 por página) e o histórico de notificações enviadas ("Ver mais antigas", 20 por vez). O envio pelos relatórios **não depende da página**: a API recebe só o filtro e seleciona todos do filtro no banco.
- **Envio por filtro** (Profissional e Rede): em Notificações, o público pode ser os aniversariantes de um mês ou os inativos há 30/60/90 dias (até 03/12/2026 era o botão "Enviar notificação" na tela de Relatórios). Vai para os clientes do filtro que aceitaram promoções; a prévia (`GET /api/admin/announcements/preview`) mostra quantos estão no filtro e quantos recebem. Cada envio conta 1 no limite do mês, igual ao envio para todos. O público fica gravado em `announcements.segment` (`all`, `birthdays:MM`, `inactive:DIAS`) e aparece no histórico.
- **Notificação por unidade (27/11/2026):** com 2 ou mais unidades ativas, o envio (em Notificações e pelos filtros dos Relatórios) tem a escolha da unidade, combinável com todos os públicos (`storeId` em `POST /api/admin/announcements` e em `GET /api/admin/announcements/preview`; sem ela, vai para todas). Cliente da unidade = tem, em algum cartão do estabelecimento, a unidade de cadastro (ver "Unidade de cadastro") ou algum lançamento nela; quem frequenta duas unidades é das duas, e quem entrou pelo QR da unidade já recebe antes do primeiro selo. Continua só para quem aceitou promoções e conta 1 no limite do mês, como qualquer envio. A unidade fica gravada em `announcements.store_id` e aparece no histórico ("Todos que aceitaram promoções · Joinville").
- **Limite de notificações do estabelecimento por mês** (30/11/2026): o plano define a quantidade **por unidade contratada** (`plans.announcements_per_store`, `null` = ilimitado; mês do calendário no horário de Brasília): Essencial 1, Profissional e Piloto 5, Rede 8. O limite do estabelecimento é esse número × as unidades contratadas (inclusas + `extra_stores`, mesmo que nem todas estejam ativas): Profissional com 1, 2 e 3 unidades = 5, 10 e 15; Rede com 3, 4 e 5 = 24, 32 e 40. É uma **cota única**: vale para envios a qualquer unidade ou a todas, sem saldo por loja (só o gestor envia, e saldo por loja travaria o envio geral e desperdiçaria a cota das lojas paradas). Com o plano vencido vale o Essencial e as extras não contam (1 por mês). Até 30/11/2026 o limite era fixo por plano (8 no Profissional e no Piloto, 30 na Rede), sem olhar para as unidades. A plataforma altera com `announcementsPerStore` em `PUT /api/platform/plans/{CODE}`. O uso aparece em Notificações e em Meu plano.
- **Excluir a conta** apaga as notificações do cliente.
- **Telas do cliente sem "piscar":** Cartões, Meu QR, Ler QR, Conta, cartão e Notificações ficam no layout `app/(cliente)/layout.tsx`, que carrega o cliente uma vez e mantém o cabeçalho e o menu montados entre as trocas de tela.
- **Pendente:** notificações antigas não são apagadas automaticamente (avaliar uma limpeza depois de alguns meses).

## Notificações e relatórios numa tela só (03/12/2026)

- **Por que juntou:** os relatórios de aniversariantes e inativos serviam, na prática, para escolher a quem mandar notificação, e a tela de Notificações mandava o gestor para Relatórios para filtrar. Agora o envio é um fluxo só em **Notificações**: (1) para quem, (2) mensagem, (3) conferir e enviar.
- **Para quem:** Todos, Aniversariantes (mês) ou Inativos (30/60/90 dias), mais a unidade com 2 ou mais unidades ativas. A contagem ("N clientes recebem", de quantos no filtro) vem da prévia (`GET /api/admin/announcements/preview`) e muda junto com a escolha.
- **Sugestão de texto por público** (parabéns, "estamos com saudade"): troca ao mudar de público só enquanto o gestor não editou o texto.
- **A lista continua existindo:** abaixo do envio aparecem os clientes do público escolhido (o antigo relatório, paginado), então dá para só consultar os aniversariantes sem enviar nada. As listas ganharam o filtro de unidade (`storeId` em `GET /api/admin/reports/birthdays` e `/inactive`), com a mesma regra do envio.
- **Essencial:** Aniversariantes e Inativos aparecem com cadeado e o convite para o Profissional, em vez de uma tela inteira bloqueada.
- **Relatório por funcionário** foi para **Funcionários**, na aba "Lançamentos por funcionário" (mesmo recurso de plano de antes).
- **Exportar clientes (CSV)** foi para **Clientes**, com filtros: todos, aniversariantes do mês ou inativos, a unidade e "só quem aceita promoções" (`type`, `month`, `days`, `storeId` e `promotions=1` em `GET /api/admin/customers/export.csv`). Continua uma linha por cartão e só quem aceitou os Termos atuais; o nome do arquivo leva o filtro.
- **Relatórios saiu do menu;** `/painel/relatorios` redireciona para Notificações. O nome "Notificações" ficou: "Campanhas" confundiria com o serviço futuro "Campanhas pelo WhatsApp".

## Arquivar cartão (03/12/2026)

- **Uma ação só, "Arquivar cartão"**, na tela do cartão. Não existe "excluir cartão": como os selos têm que valer quando o cliente volta, excluir e arquivar seriam a mesma coisa por baixo. Apagar os dados de verdade continua sendo pela exclusão da conta.
- **Só muda a visibilidade** (`memberships.archived_at`). Saldo, recompensas e histórico ficam; o cartão vai para "Arquivados", no fim da carteira, e sai do destaque de recompensas. O painel do estabelecimento não muda: o cliente continua na lista e nos relatórios.
- **Volta sozinho** com um novo lançamento, um resgate ou a leitura do QR do balcão, de onde parou. O cliente também restaura pelo app (em "Arquivados" ou no próprio cartão).
- **Por cartão, não por estabelecimento:** quem tem dois programas no mesmo lugar arquiva um e mantém o outro. Ler o QR do balcão restaura todos os do estabelecimento.
- **Promoções:** o modal de confirmação pergunta "Desabilitar promoções do estabelecimento?" (só para quem recebe). Vem desligado: o cliente escolhe. Como o consentimento é por estabelecimento, desligar vale para todos os cartões dele lá. Restaurar não religa as promoções.
- **Recompensa disponível** não impede arquivar; o modal avisa, e ela pode ser resgatada no caixa normalmente.
- API: `PATCH /api/me/memberships/{id}/archive` com `{ archived, disablePromotions? }`; `archivedAt` vem na lista e no detalhe do cartão.

## Notificações no celular (Web Push) (20/11/2026)

- **Quem ativar recebe no celular; quem não ativar continua vendo só no sino.** Ativa em Conta → "Notificações no celular" ou pelo convite na tela de Notificações. Vale por aparelho e pode ser desligado a qualquer momento.
- **Padrão Web Push com chaves VAPID** (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; gerar uma vez com `npx web-push generate-vapid-keys`). Sem as chaves o recurso fica escondido no app. Trocar as chaves desativa o push de todos os aparelhos até cada cliente abrir o app de novo.
- **Onde funciona:** Android e computador no navegador ou no app instalado. No iPhone (iOS 16.4+) só com o Acumulaê na Tela de Início; fora dele o app explica como instalar.
- **Envio fora da transação**, por uma fila no próprio Postgres (seção "Fila de envio do push" abaixo).
- **Quem ativa agora não recebe as antigas:** ao ativar o primeiro aparelho, as pendentes ficam só no sino.
- **Aparelhos** em `push_subscriptions` (até 10 por cliente). O endereço do navegador passa para quem logou por último; sair da conta desativa o aparelho; o serviço de push responder 404/410 remove o aparelho; excluir a conta apaga todos.
- **Segurança:** a API só envia para os serviços de push conhecidos (FCM, Mozilla, Apple, Windows) via HTTPS. Sem isso, um endereço cadastrado pelo cliente poderia fazer a API chamar endereços internos.
- **Ao tocar** na notificação, o app abre o cartão (ou a tela de Notificações) e a marca como lida. Com o app aberto, o sino atualiza na hora.

## Fila de envio do push (29/11/2026)

- **Por que mudou:** o envio antigo marcava a notificação como enviada antes de enviar, com 10 envios simultâneos e uma fila só. Erro temporário do serviço de push ou queda da API no meio perdia o push; um aviso para muitos clientes atrasava o "você ganhou um selo" de todos os estabelecimentos; e o que não saísse em 15 min era descartado sem registro (perto de 45 mil aparelhos por janela).
- **Tabela `push_deliveries`:** uma linha por notificação e aparelho, com `status` (`PENDING`, `SENT`, `FAILED`, `EXPIRED`), tentativas, próxima tentativa e prazo. A cada 3 s a rodada (1) converte as notificações novas em envios e marca `notifications.pushed_at`, que passa a significar "entrou na fila" (cliente sem aparelho também é marcado, sem gerar envio); (2) reserva um lote com `FOR UPDATE SKIP LOCKED` e envia.
- **Reserva em vez de marcar como enviado:** ao pegar o lote, a rodada empurra `next_attempt_at` para depois do pior caso da rodada. Se o processo cair, a reserva vence e o envio volta para a fila. Por isso um envio pode, raramente, sair duas vezes; o celular mostra uma só (a notificação usa o id como `tag`).
- **Prioridade:** movimentação (selo, resgate, estorno) sai sempre antes de aviso do gestor.
- **Prazo:** movimentação vai para o celular por até 15 min; aviso, por até 6 h (`PUSH_ANNOUNCEMENT_TTL_HOURS`). Passou disso, ou o cliente leu no app antes, fica só no sino (`EXPIRED`).
- **Nova tentativa:** 429, 5xx, erro de rede e tempo esgotado voltam para a fila com espera de 30 s, 1 min, 2 min e 4 min (até 5 tentativas), respeitando o `Retry-After`. Outros 4xx encerram como `FAILED`; 404/410 removem o aparelho, como antes.
- **Ajustes:** `PUSH_CONCURRENCY` (padrão 30), `PUSH_BATCH` (200) e `PUSH_TIMEOUT_MS` (10000). Com o serviço de push simulado a 200 ms por envio, a fila entregou 48 envios/s com 10 simultâneos, 134/s com 30 e 231/s com 50; sem a espera, 5.400/s (o banco não é o limite).
- **Acompanhar:** `GET /api/platform/push` mostra quantos envios esperam, há quanto tempo o mais antigo está na fila e o resultado das últimas 24 h. Cada rodada também vai para o log. Envios encerrados há mais de 7 dias são apagados.
- **Processo separado (opcional):** `dist/worker.js` roda só o envio, na mesma imagem. No compose de produção é o serviço `push-worker`, ligado com `COMPOSE_PROFILES=worker` e `PUSH_LOOP=off` (para a API parar de enviar). Só vale a pena perto de 300 envios/s; abaixo disso o envio dentro da API dá conta.
- **Aviso sem travar o caixa:** o envio do aviso trava a linha do estabelecimento com `FOR NO KEY UPDATE` (antes `FOR UPDATE`), então os lançamentos do estabelecimento não esperam o aviso terminar de gravar.
- **Aviso não sai em dobro:** `POST /api/admin/announcements` exige o header `Idempotency-Key` (8 a 100 caracteres, letras, números, `-` e `_`), como os lançamentos do caixa. Repetir a chamada com a mesma chave, por clique duplo ou nova tentativa depois de uma resposta perdida, devolve o aviso já enviado (`replay: true`) sem enviar de novo nem gastar o limite do mês. A chave vale por estabelecimento (`announcements.idempotency_key`) e não confere o conteúdo: mesma chave com outro texto devolve o primeiro aviso. O painel gera uma chave por conteúdo (muda ao editar título, texto, filtro ou unidade) e não dispara um segundo envio enquanto o primeiro não termina.

## Versão dos Termos de Uso (20/11/2026)

- Os Termos agora dizem que, ao participar do programa de um estabelecimento, ele recebe nome, telefone, e-mail, data de nascimento e o histórico naquele estabelecimento, e pode exportar esses dados. Ofertas e notificações de promoção continuam dependendo do consentimento por estabelecimento (seção 10).
- `customers.terms_version` guarda a versão aceita (`TERMS_VERSION` em `apps/api/src/common/terms.ts`). Quem aceitou antes do controle de versões fica com nulo.
- Quem aceitou uma versão antiga vê no app o aviso "Atualizamos os Termos de Uso" (`termsOutdated` em `/api/me`) e aceita com `POST /api/me/terms`; se não aceitar, pode sair da conta.
- **A exportação em CSV só inclui quem aceitou a versão com o compartilhamento** (`TERMS_DATA_SHARING_SINCE`). Ao mudar o texto dos termos, troque `TERMS_VERSION`.
- A lista de clientes e os relatórios do painel continuam mostrando o telefone completo só de quem aceitou promoções.
- **Pendente:** revisar o texto dos Termos e da Política com assessoria jurídica (LGPD) antes do lançamento.

## Área da plataforma (01/12/2026)

- **Papel no usuário, não um "estabelecimento administrativo".** O estabelecimento é a fronteira de isolamento dos dados; um falso apareceria em listagens, no guia e nas contagens de plano, e o poder de administrar viraria "ser gestor do estabelecimento X". O papel fica em `staff_users.platform_role` (`ADMIN` ou `DEVELOPER`), com o mesmo login, sessão e recuperação de senha do painel.
- **`DEVELOPER` é o `ADMIN` mais as telas técnicas.** O `ADMIN` gerencia estabelecimentos e planos. O `DEVELOPER` faz o mesmo e ainda vê a fila de notificações, a reconciliação, a auditoria e os usuários da plataforma. Só o `DEVELOPER` dá ou tira acesso: assim um `ADMIN` não consegue se promover.
- **Planos: o `ADMIN` só consulta (12/12/2026).** Criar ou alterar um plano (`PUT /api/platform/plans/{CODE}`) passou a ser só do `DEVELOPER` (e da chave): a mudança vale na hora para todos os estabelecimentos do plano. O `ADMIN` continua cadastrando e editando estabelecimentos, inclusive trocando o plano de um deles, e vê a tela de Planos sem os botões "Novo plano" e "Editar"; na API recebe 403 `PLATFORM_ROLE_REQUIRED`.
- **A chave continua sendo a credencial raiz.** `X-Platform-Key` vale como `DEVELOPER` e segue servindo aos scripts. O primeiro usuário nasce com ela (`POST /api/platform/users`), não por uma tela, e ela recupera o acesso se todos os desenvolvedores o perderem. `PLATFORM_ALLOWED_IPS` restringe só a chave: a sessão tem que funcionar de qualquer rede.
- **Login recente para a área.** A sessão do painel dura 180 dias; para a plataforma ela só vale por `PLATFORM_SESSION_HOURS` (12 h) depois do login. Passado isso, a API responde 401 `PLATFORM_REAUTH` e a tela pede a senha de novo, sem derrubar o painel do estabelecimento.
- **Conta nova define a senha por link** (72 h, uso único), enviado por e-mail e devolvido na resposta. Quem já tem conta no painel ganha o papel e mantém a senha; nesse caso nenhum e-mail é enviado.
- **Ninguém altera o próprio papel**, para não ficar sem `DEVELOPER` por engano.
- **Auditoria:** pela sessão, só o que altera algo é registrado (as consultas das telas encheriam o log); com a chave, tudo, como antes. O autor fica em `platform_audit_log.staff_user_id` (vazio = chave).
- **Pendente:** verificação em duas etapas para quem tem papel de plataforma, e uma regra de senha mais forte que a do painel (hoje vale a mesma, mínimo de 6 caracteres).
- **Pendente:** excluir estabelecimento. Hoje só dá para suspender.

## Limites contra força bruta (25/11/2026)

- **Em memória** (`RateLimitStore`, em `apps/api/src/rate-limit/`), como o limite de login que já existia: vale para uma instância da API. Reiniciar a API zera os contadores e a lista de IPs onde cada conta já entrou. Com mais de uma instância, mover para o Redis.
- **Bloqueio em vez de atrasar a resposta.** Segurar a resposta a cada erro deixaria conexões abertas no servidor, e o atacante só dispararia mais requisições em paralelo. O 429 imediato com bloqueio progressivo custa menos e freia mais.
- **A conta não é bloqueada por erros de vários IPs**, para ninguém conseguir travar a conta dos outros: o login fica pausado só em IPs onde ela nunca entrou (até 10 por conta), e o dono recebe um e-mail.
- **Limites folgados nas rotas públicas**, porque vários clientes podem dividir o IP do Wi-Fi do estabelecimento. Valores em `apps/api/src/auth/rate-limiter.service.ts` (login e "Esqueci minha senha") e `apps/api/src/rate-limit/limits.ts` (demais rotas).
- Regras completas na RN-13 da especificação.

## Tema claro/escuro (04/12/2026)

- **Troca de paleta, não `dark:` por tela.** As telas usam as cores do Tailwind direto (`text-stone-600`, `bg-brand-50`…). O tema escuro redefine essas variáveis em `apps/web/src/app/globals.css` (`:root[data-theme='dark']`): os tons claros viram fundos escuros e os tons de texto clareiam. Tela nova já sai certa nos dois temas sem classe extra.
- **Fundos têm nome próprio:** `bg-surface` (cartões, menus, campos) e `bg-canvas` (fundo das telas do painel e do caixa). `bg-white` ficou só para o que é branco nos dois temas (fundo de QR, bolinha do interruptor, logo do estabelecimento).
- **Preenchimento sob texto branco não muda** (`brand-600`, `red-600`, `emerald-600`). Como os tons 700–900 clareiam no escuro, hover e fim de degradê usam `brand-strong`/`brand-deep`, e os poucos casos restantes usam a variante `dark:`.
- **Ilhas claras (`.theme-light`):** os cartões com as cores do estabelecimento, os QR codes e a landing continuam claros no tema escuro. As cores do estabelecimento são escolhidas e conferidas contra fundo branco (`contrastRatio` no Perfil); num fundo escuro, uma cor escura sumiria.
- **A impressão sai sempre clara:** as regras do tema escuro estão dentro de `@media screen`.
- **A escolha fica no navegador** (`localStorage`, chave `acumulae:theme`), não na conta: vale para cliente, caixa e painel naquele aparelho, e o padrão é acompanhar o tema do sistema. Um script no `<head>` (`lib/theme-script.ts`) aplica antes da primeira pintura, para a tela não piscar clara.
- **Onde troca:** Conta (cliente), rodapé do menu (painel e plataforma) e cabeçalho do caixa.
- **Pendente:** `public/offline.html` e os e-mails continuam só claros.

## Indicadores de retorno (04/12/2026)

- **Onde:** na própria tela **Indicadores** (`/painel`), abaixo dos números do mês, só nos planos com relatórios (Profissional, Piloto e Rede; `plans.reports`). No Essencial o painel fica como era, sem variação nem gráficos. A API é `GET /api/admin/insights?months=6|12` (403 `PLAN_FEATURE_UNAVAILABLE` fora do plano).
- **Sem tabela nova:** tudo é calculado na hora a partir de `ledger_entries` (`apps/api/src/admin/insights.service.ts`). Se pesar em estabelecimentos grandes, o caminho é um resumo diário por cliente, não mudar as definições.
- **Visita = um dia por cliente** (no fuso da instância) com pelo menos um crédito não estornado. Dois lançamentos na mesma compra não viram "retorno no mesmo dia". Os "lançamentos" dos números do mês continuam contando cada crédito.
- **Novo x recorrente:** novo é o cliente cuja primeira visita no estabelecimento foi naquele mês; recorrente é quem já tinha vindo antes. Vale a primeira visita, não a data do cadastro: quem se cadastrou pelo QR do balcão e nunca recebeu selo não entra.
- **Intervalo entre visitas:** dias entre uma visita e a seguinte do mesmo cliente, para os retornos que aconteceram no período escolhido. O número em destaque é a **mediana** ("metade dos retornos acontece em até N dias"), porque um cliente que volta depois de 8 meses distorce a média. Faixas: até 7, 8–15, 16–30, 31–60, 61–90, 91–180 e mais de 180 dias.
- **Variação contra o mês anterior:** o mês em andamento compara com o **mesmo tempo decorrido** do mês anterior (dia 4 às 15h contra dia 4 às 15h), não com o mês inteiro, senão todo começo de mês pareceria queda. Sem base de comparação (anterior zerado) a variação não aparece. Os números do mês e os do período de comparação saem da mesma função (`periodFigures`), para não divergirem.
- **Filtro de mês:** nos planos com relatórios, um seletor no topo troca o mês dos números (os cartões de cima e os de retorno), do mês do cadastro do estabelecimento ou do primeiro cartão até o corrente, no máximo 24 meses para trás (`?month=AAAA-MM` em `GET /api/admin/dashboard` e `/insights`; no Essencial um mês anterior responde 403). Mês fechado compara com o anterior inteiro. "Clientes vinculados" passa a ser o total até o fim do mês escolhido; "Recompensas a resgatar" é sempre o saldo de agora. Os gráficos não seguem o seletor: vão sempre até o mês corrente.
- **Sem atalhos na tela:** os blocos "QR do balcão" e "Em breve no Acumulaê" saíram dos Indicadores, em todos os planos, porque os dois já estão no menu lateral. O aviso de "Falta o programa de fidelidade" continua.
- **Alcance:** os números são dos clientes que usam o cartão, não de todo o movimento da loja. A tela diz isso.
- **Gráficos:** Recharts, carregado sob demanda só para quem tem o recurso (`components/insights-charts.tsx`). As cores das séries são variáveis em `globals.css` (`--color-chart-returning`, `--color-chart-new`), conferidas para daltonismo e contraste nos dois temas; o azul da marca (`accent-600`) ficou de fora por ser escuro demais no tema claro e claro demais no escuro. Cada gráfico tem "Ver os números" (tabela) e a dica ao passar o mouse.
- **Dados de demonstração:** `scripts/seed-demo-indicadores.cjs` cria o estabelecimento `exemplo-indicadores` com 13 meses de visitas e um gestor de teste (só em banco local).
- **Retorno depois da 1ª visita (etapa 2):** dos clientes que fizeram a primeira visita em cada mês, quantos voltaram em até 30 e em até 60 dias. O mês só entra na linha depois de **fechar** (todos já tiveram 30 ou 60 dias para voltar: o último dia do mês + N dias já passou); antes disso o número aparece só na dica e na tabela, como "até agora", para um mês recente não parecer queda.
- **Frequência:** clientes do mês escolhido no topo por número de visitas no mês (1, 2 a 3, 4 ou mais). É o único bloco de baixo que segue o filtro de mês.
- **Recompensas:** liberadas e resgatadas por mês, mais três números do período dos gráficos: mediana de dias para completar o cartão (da recompensa anterior do mesmo cartão, ou da primeira visita, até a liberação), mediana de dias entre liberar e resgatar, e quantas das liberadas no período já foram resgatadas. Recompensas estornadas ficam de fora.
- **Movimento por dia e hora:** uma visita conta na hora do primeiro lançamento do dia. É uma tabela colorida (sem biblioteca), só com as horas que têm movimento; o número exato aparece ao passar o mouse.
- **Cores por gráfico:** cada par foi conferido em separado nos dois temas (`--color-chart-return30`, `--color-chart-unlocked`, `--color-chart-redeemed`). O azul é sempre "quem voltou".
- **Clientes em risco (etapa 3):** cliente com pelo menos 3 visitas que está sem aparecer há mais que o **dobro do intervalo habitual dele** (mediana dos próprios intervalos), com piso de 7 dias. Depois de 180 dias sai da lista: já é cliente inativo, assunto do público "sem visita há N dias". A tela mostra o total e os 8 que sumiram há menos tempo (os mais fáceis de trazer de volta), com atalho para o cadastro. As constantes estão no topo de `insights.service.ts`.
- **Depois das notificações:** para as 8 últimas notificações do período, quantos dos que receberam tiveram um lançamento nos 7 dias seguintes. A base é `announcements.recipients` (a fotografia do envio). Não é prova de causa: a tela diz isso, e não há grupo de comparação.
- **Ticket médio:** só aparece para quem tem programa por valor ou por pontos. Valor médio de cada compra lançada (créditos com valor, sem os estornados), com o valor lançado e o número de compras. É das compras dos clientes do programa, não o faturamento da loja.
- **Filtro por unidade:** com mais de uma unidade, um seletor no topo ("Todas as unidades" ou uma delas) vale para a tela inteira, junto com o mês (`?storeId=` em `GET /api/admin/dashboard` e `/insights`; 404 `STORE_NOT_FOUND` se a unidade não é do estabelecimento; no Essencial responde 403). **"Cliente novo" segue o filtro:** em todas as unidades é quem veio ao estabelecimento pela primeira vez; numa unidade é quem veio a ela pela primeira vez, mesmo já sendo cliente de outra. Com unidade:
  - visita é um dia com lançamento nela, e daí saem novos x recorrentes, intervalo, retorno após a 1ª visita, frequência, mapa de dia e hora e clientes em risco (quem parou de ir a essa unidade aparece em risco nela, mesmo indo a outra; a tela avisa);
  - "Clientes da unidade" usa a mesma definição das notificações por unidade (cadastro nela ou algum lançamento nela), a partir da data do cadastro ou do primeiro lançamento nela, o que vier antes; quem frequenta duas unidades conta nas duas, então a soma das unidades passa do total;
  - selos, lançamentos e ticket médio são os lançados nela; recompensa liberada é da unidade do lançamento que a liberou, e resgatada é da unidade em que foi resgatada;
  - em "Depois das notificações" entram as notificações gerais e as enviadas a ela, contando só os clientes dela que receberam e as visitas a ela.
- **Decidido (04/12/2026):** não há público "em risco" em Notificações por enquanto (o bloco só leva à tela), e a janela de 7 dias e as regras de risco ficam fixas, sem ajuste por estabelecimento.
- **Pendente:** a largura de celular não foi conferida na tela, só no computador.

## Carregamento e API travada (04/12/2026)

- **Tempo máximo:** toda chamada do web (`apps/web/src/lib/api.ts`) é cancelada depois de 20 s (`REQUEST_TIMEOUT_MS`; `timeoutMs` muda numa chamada específica) e vira o erro `TIMEOUT`, em vez de carregar para sempre. Numa leitura a mensagem pede para tentar de novo. Numa gravação não dá para saber se a ação foi feita: com `Idempotency-Key` a mensagem diz que repetir é seguro; sem ela, pede para atualizar a página e conferir antes de repetir.
- **Aviso de demora:** depois de 8 s carregando aparece "Está demorando mais que o normal…", tanto na abertura das telas (`FullPageSpinner`, em todas) quanto na camada de atualização.
- **Camada opaca (`LoadingOverlay`):** para atualizar um conteúdo que já está na tela (filtro trocado, outra página). Cobre só o conteúdo, nunca o menu nem os filtros, deixa o conteúdo sem clique e só aparece se a espera passar de 300 ms, para não piscar. Está em Indicadores, Movimentações e Clientes; as outras telas continuam como eram.
- **Erro com "Tentar de novo" (`LoadError`):** nas mesmas três telas. Quando a atualização falha, o conteúdo anterior continua na tela, com o erro em cima.
- **Resposta atrasada:** o `useLoad` só aceita a resposta da chamada mais recente; a de um filtro antigo que chega depois é ignorada.
- **Não feito:** camada sobre formulários e modais durante uma gravação. Os botões já ficam travados enquanto a ação roda (`loading`), e o tempo máximo vale para elas também.

## Oito modelos de cartão (04/12/2026)

- **Cinco modelos novos:** `card_style` ganhou `LISTRAS`, `PONTILHADO`, `BRILHO`, `NOITE` e `SUAVE` (migration `20261207090000_card_styles_extra`), somando 8 com Clássico, Degradê e Moldura. O desenho de cada um fica em `apps/web/src/lib/card-theme.ts`; a API só guarda o nome.
  - **Listras:** topo na principal com listras diagonais na secundária; selos e barra na secundária.
  - **Pontilhado:** topo na principal com bolinhas na secundária; selos na principal e borda na secundária.
  - **Brilho:** topo na principal com um brilho da secundária no canto de cima; selos e borda na principal.
  - **Noite:** topo escuro com um brilho da secundária e texto branco; selos na principal e borda escura.
  - **Suave:** topo claro, num tom da principal, com o texto na principal escurecida; selos e barra na secundária.
- **Quem tem o quê:** Clássico, Degradê, Moldura e a **cor secundária** passaram a valer em todos os planos, inclusive o Essencial (até aqui o Essencial só tinha o Clássico, sem secundária). Os cinco novos pedem `plans.card_customization` (Piloto, Profissional e Rede), que mudou de sentido: de "cor secundária e modelos" para "modelos extras". A lista dos básicos está em `BASE_CARD_STYLES` (`apps/api/src/common/branding.ts`), espelhada no campo `extra` de `CARD_STYLES` no web.
- **Downgrade ou vencimento:** o modelo extra deixa de aparecer para o cliente (cai no Clássico), mas fica guardado e volta num upgrade; as cores continuam. No painel, quem não tem o recurso vê os cinco modelos com cadeado.
- **Sem secundária:** as estampas (listras, bolinhas, brilho) usam um tom mais claro ou mais escuro da própria principal, então os modelos novos funcionam com uma cor só.
- **Leitura do texto:** quando a secundária pede o texto da outra cor (secundária escura sobre principal clara, ou o contrário), a estampa entra com metade da força, para o nome e o contador não sumirem. No Noite o texto é sempre branco, e uma secundária clara entra mais fraca no brilho.
- **Não feito (a planejar):** imagem de fundo enviada pelo estabelecimento, com cor do texto escolhida por ele.

## Landing 2 em 1: cliente e estabelecimento (04/12/2026)

- **Um seletor troca a página inteira:** "Sou cliente" / "Tenho um estabelecimento" no topo da landing (`apps/web/src/components/landing.tsx`). Cada lado tem o seu título, chamada, "Como funciona", benefícios e chamada final; uma faixa escura convida a ver o outro lado. Abre no lado do cliente, que é a maioria das visitas.
- **Link direto:** `/#estabelecimentos` abre no lado do estabelecimento e `/#planos` abre já na seção de planos (para mandar a um lojista). Trocar de lado atualiza o endereço.
- **Planos sem preço:** a seção de planos aparece só no lado do estabelecimento, com o que Essencial, Profissional (em destaque, "Mais escolhido") e Rede incluem, e um botão "Entrar em contato" em cada um. O valor é passado na conversa. O texto é fixo na landing e espelha a grade padrão de `apps/api/src/plans/plans.ts`: a página é pública e não consulta a API, então **mudar a grade na plataforma pede atualizar a landing**. O Piloto não aparece.
- **Plano Básico na landing (12/12/2026):** o Básico foi criado na plataforma (`/plataforma`) e só existe no banco, não na grade padrão do código. A landing passou a mostrar quatro planos, na ordem Básico, Essencial, Profissional e Rede, ainda sem preço. O Básico tem 1 programa, 1 unidade, 1 acesso (o do gestor), 1 ícone de selo e suporte por e-mail, sem notificações aos clientes. O Essencial virou "Tudo do Básico, e mais" e passou a mostrar 3 notificações por mês, como está na plataforma (a grade padrão do código ainda diz 1).
- **Plano sem notificações (12/12/2026):** "Avisos por mês, por unidade" aceita 0 em `/plataforma` e em `PUT /api/platform/plans/{CODE}` (antes o mínimo era 1; os outros limites continuam a partir de 1). Com 0, o envio responde 403 `PLAN_FEATURE_UNAVAILABLE`, a tela de Notificações do painel avisa que o plano não inclui o recurso, "Meu plano" mostra "Não incluídas no seu plano" e a comparação de planos mostra "—". As notificações automáticas do cartão (lançamento, recompensa, resgate) não dependem desse limite.
- **Contato pelo WhatsApp:** os botões de contato da landing abrem o WhatsApp do `SALES_WHATSAPP` (o mesmo de "Novos serviços" no painel) com a mensagem já escrita, citando o plano quando o clique vem de um plano. Sem o número configurado, continuam abrindo as opções de e-mail, como antes.
- **Só o que o sistema faz:** os benefícios do estabelecimento listam o que existe hoje (programa por visita ou por valor, 8 modelos de cartão, caixa por QR ou telefone, notificações com filtro, indicadores de retorno, relatório por funcionário, CSV, painel da rede). O guia de estabelecimentos não entrou porque o app do cliente ainda não tem essa tela.

## Programa por pontos (16/12/2026)

- **Terceiro tipo de programa (`PONTOS`):** ao lado de selo e valor, que não mudaram. Cada produto cadastrado dá uma quantidade fixa de pontos, e cada ponto abate um valor fixo da compra (ex.: 1 ponto = R$ 0,10). Está em todos os planos e conta no limite de programas ativos. Migration `20261216090000_points_programs`; as contas ficam em `apps/api/src/loyalty/points.ts`.
- **Produtos:** só o gestor cadastra, na tela do programa (nome, preço, pontos; até 100). Só produto cadastrado dá pontos. O lançamento guarda uma cópia do nome, do preço e dos pontos: mudar, desativar ou excluir um produto não altera o histórico.
- **No caixa:** depois de identificar o cliente (QR ou telefone) aparecem os produtos com − e +. A tela mostra o total, mas quem calcula os pontos é a API. O QR temporário também é gerado pelos produtos.
- **Resgate:** o atendente informa o total da compra e quantos pontos o cliente quer usar. A tela já vem com todos os que couberem, mesmo que não cubram tudo, e dá para usar só uma parte. A compra com desconto **não dá pontos**: a API não tem como ligar as duas coisas, então a tela avisa para não lançar os produtos depois.
- **Mínimo para usar (opcional):** é o saldo que o cliente precisa ter, em **todo** resgate. Se depois de usar ele ficar abaixo do mínimo, precisa juntar de novo. Com o saldo acima do mínimo, ele escolhe quantos pontos usar, inclusive menos que o mínimo.
- **Cartão antigo:** com a opção ligada no programa, o caixa lança pontos sem compra, uma vez por cliente e até o máximo definido. Fica no histórico como "Pontos do cartão antigo", com o nome de quem lançou, e não conta como visita. Depois de um estorno pode ser refeito.
- **Valor do ponto:** o gestor pode mudar a qualquer momento, mesmo com clientes. O novo valor vale na hora para os saldos (a tela avisa antes de salvar); os descontos já dados guardam o valor da época. Se mudar com a tela do caixa aberta, o resgate é recusado (`POINTS_CHANGED`), para não cobrar diferente do que está na tela. O tipo do programa continua travado.
- **Programa desativado:** não aceita lançamentos, mas os pontos que o cliente já tem ainda podem ser usados.
- **Relatórios:** o resgate de pontos conta como visita e como recompensa resgatada.
- **Não feito:** validade dos pontos, pontos por valor gasto e categorias de produtos.
