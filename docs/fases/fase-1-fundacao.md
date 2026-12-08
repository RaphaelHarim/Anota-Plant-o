# Fase 1 — Fundação: relatório de entrega

> Status: **concluída**. Base: propostas padrão D1–D16 aprovadas pelo cliente (ver `docs/09-decisoes-pendentes.md`).

## 1. O que foi desenvolvido

### Monorepo
- **pnpm workspaces + Turborepo** com pipelines `build`, `lint`, `typecheck`, `test` e `test:e2e`.
- `packages/config`: tsconfig base estrito (`strict`, `noUncheckedIndexedAccess`).
- `packages/domain`: fonte única de regras compartilhadas por API, web e mobile:
  - **dinheiro** em centavos inteiros, taxas em bps, arredondamento bancário (half-even) em BigInt;
  - **fórmulas** de conversão, CAC, ROI, comissão e meta (retornam `null` em divisão por zero);
  - **catálogo RBAC**: 4 papéis × 50 permissões com escopo `ALL`/`OWN`, espelhando a matriz da Fase 0;
  - **schemas Zod** de entrada (login, convites, senha, membros, organização, termos);
  - **termos comerciais padrão** (R$ 500/mês, R$ 100/ação, 20%, meta 1.000, D1–D7).

### Backend (`apps/api`, NestJS)
| Área | Entrega |
|---|---|
| Banco | Prisma + PostgreSQL, 2 migrations (`init`, `security_rls`), UUID v7, `timestamptz` |
| Multi-tenancy | Três papéis de banco (`anota_owner`, `anota_app`, `anota_system`), **RLS com `FORCE`** em todas as tabelas de tenant, contexto por transação (`SET LOCAL app.org_id/app.user_id`), FK composta `(organization_id, membership_id)` em sessões |
| Autenticação | Login, seleção/troca de organização, refresh com **rotação e detecção de reuso**, logout, logout de todos os dispositivos, revogação de sessões, recuperação de senha com token de uso único |
| Tokens | Access JWT **EdDSA (Ed25519)** de 15 min com `kid`; refresh opaco de 256 bits armazenado só como SHA-256; web via cookie `HttpOnly/Secure/SameSite=Strict` em `/v1/auth` + header anti-CSRF + checagem de `Origin`; mobile via corpo (SecureStore) |
| Senhas | argon2id (parâmetros OWASP), política mínima, comparação com tempo constante para e-mail inexistente |
| Convites | Cadastro apenas por convite; token de uso único (7 dias); aceite cria conta (ou confirma senha da conta existente), registra consentimentos LGPD e já autentica |
| RBAC | Guard global **deny-by-default**: rota sem `@Public`, `@AuthenticatedOnly` ou `@RequirePermission` é negada. A cada requisição o banco confirma sessão ativa, membro ativo e **versão de permissões** (mudança de papel invalida tokens antigos na hora) |
| Gestão | Usuários/membros (papel, status, revogar sessões), organização, **termos comerciais versionados e imutáveis**, auditoria paginada |
| Auditoria | `audit_logs` append-only (trigger + privilégios), gravada na mesma transação da operação, com mascaramento de campos sensíveis e IP pseudonimizado (HMAC) |
| Rate limit | Redis (Lua atômico): global por IP, login por conta e por IP, recuperação de senha, resgate de tokens, refresh |
| Erros | `application/problem+json` com `code` estável; tokens de convite mascarados em respostas e logs |
| Logs | pino JSON com `x-request-id`, redação de credenciais/cookies/tokens |
| E-mail | Porta `EmailTransport` (SMTP para Mailpit/SES/Resend; memória para testes) com templates pt-BR escapados |
| Saúde | `/v1/health/live` e `/v1/health/ready` (PostgreSQL + Redis) |
| Operação | `dist/cli/seed-catalog.js` (catálogo RBAC), `dist/cli/bootstrap-organization.js` (cria tenant, termos e convite do 1º admin), `keys:generate`, `seed-demo` (somente dados fictícios, bloqueado em produção) |

### Infraestrutura
- `infrastructure/docker/api.Dockerfile`: multi-stage, usuário não-root, `tini`, healthcheck; *targets* `runtime` (padrão) e `migrate` (job de release).
- `docker-compose.yml`: PostgreSQL 16 (com criação dos papéis), Redis 7, Mailpit, job `migrate` e API.
- `.github/workflows/ci.yml`: lint, tipos, unitários, **checagem de migration pendente**, e2e com Postgres/Redis reais, auditoria de dependências, build das imagens.

## 2. Endpoints entregues (`/v1`)

| Método | Rota | Acesso |
|---|---|---|
| POST | `/auth/login`, `/auth/select-organization`, `/auth/refresh`, `/auth/password/forgot`, `/auth/password/reset` | público |
| GET / POST | `/auth/invitations/:token`, `/auth/invitations/:token/accept` | público (token do convite) |
| POST | `/auth/switch-organization`, `/auth/logout`, `/auth/logout-all` | autenticado |
| GET / DELETE | `/me`, `/me/sessions`, `/me/sessions/:id` | autenticado |
| GET / PATCH | `/organization` | `organization.read` / `organization.update` |
| GET / POST | `/commercial-terms` | `terms.read` / `terms.manage` |
| GET / PATCH / POST | `/users`, `/users/:membershipId`, `/users/:membershipId/sessions/revoke` | `user.read` / `user.manage` / `session.manage_all` |
| GET / POST / DELETE | `/invitations`, `/invitations/:id` | `invitation.read` / `invitation.create` / `invitation.revoke` |
| GET | `/audit-logs` | `audit.read` |
| GET | `/health/live`, `/health/ready` | público |

## 3. Testes executados e resultados

| Suíte | Ferramenta | Resultado |
|---|---|---|
| Domínio (dinheiro, métricas, RBAC, schemas, projeção R$ 18.000/120 ações) | Vitest | **17/17** ✅ |
| Unitários da API (ambiente, cripto, mascaramento, validação) | Jest | **7/7** ✅ |
| Autenticação e sessões | Jest + Supertest + Postgres/Redis reais | **22/22** ✅ |
| Convites e cadastro | idem | **6/6** ✅ |
| **Isolamento multi-tenant** (HTTP + RLS no banco) | idem | **17/17** ✅ |
| **Matriz de permissões** (11 endpoints × 4 papéis + escopo OWN) | idem | **46/46** ✅ |
| Gestão (membros, termos versionados, organização, auditoria) | idem | **10/10** ✅ |
| Lint (inclui proibição de `$queryRawUnsafe`/`$executeRawUnsafe`) | ESLint | ✅ |
| Tipos | `tsc --noEmit` | ✅ |
| Migration pendente (schema × migrations) | `prisma migrate diff --exit-code` | ✅ sem diferenças |
| Build de produção + fluxo real via HTTP (bootstrap do tenant **Anota Plantão** → aceite do convite → `/me` → termos → convite de gestor → auditoria) | `node dist/main.js` + curl | ✅ |
| Imagem Docker (runtime e migrate): não-root, healthcheck `healthy`, migrations idempotentes, catálogo sincronizado | Docker | ✅ |
| `docker-compose.yml` | `docker compose config` | ✅ sintaxe (subida completa não executada — ver pendências) |

**Total automatizado: 125 testes passando, 0 falhas.**

Destaques do que os testes garantem:
- Usuário da organização A não lê, altera, revoga nem referencia nada da B (inclusive com token adulterado).
- Mesmo com código sem filtro, o papel `anota_app` só enxerga a organização do contexto; sem contexto, não enxerga nada; não acessa refresh tokens nem pedidos de redefinição.
- Auditoria e termos comerciais não podem ser alterados nem apagados, nem pelo papel de sistema.
- Reuso de refresh token derruba a sessão inteira e envia alerta.
- Mudança de papel/suspensão invalida o acesso imediatamente.
- Respostas idênticas para senha errada e e-mail inexistente; recuperação de senha não revela cadastro.

## 4. Decisões técnicas tomadas nesta fase

| Decisão | Motivo |
|---|---|
| **NestJS 11, Prisma 6.19, TypeScript 5.9, Jest 29, Vitest 3, Zod 4, jose 5** | Linhas estáveis e maduras. As majors mais recentes (NestJS 12 só-ESM, Prisma 8 em RC marcado como `latest`, TypeScript 7 com compilador novo, jose 6 só-ESM) trazem risco de compatibilidade com decorators/CommonJS/Jest sem benefício para o produto agora. Atualização planejada como pendência técnica. |
| Papéis de sistema globais (sem `organization_id`) | Evita `UNIQUE` com `NULL` e drift do Prisma. Papéis customizados por organização ficam para quando houver demanda. |
| Sessão (família) + tabela `refresh_tokens` | Permite rotação, detecção de reuso e "dispositivos conectados" com histórico. |
| Papel `anota_system` (BYPASSRLS) | Usado **somente** em fluxos sem tenant (login, refresh, convites, recuperação de senha, bootstrap, lista de organizações do próprio usuário) e saúde. Sem DDL, sem DELETE. |
| Regra `LAST_ADMIN` | Com papéis de sistema não é alcançável pela API (quem altera um admin é outro admin ativo); mantida como defesa para papéis customizados futuros. |
| E-mails "dispare e esqueça" | Não bloqueiam a resposta nem permitem enumeração por tempo. Migram para fila (BullMQ) com retentativas na fase de notificações. |
| Setup de testes não destrutivo | `prisma migrate deploy` + `TRUNCATE` restrito a bancos `*_test` (trava no código). |

## 5. Pendências

| # | Pendência | Quando |
|---|---|---|
| P1 | Atualizar para NestJS 12 / Prisma 7+ / TypeScript 7 / jose 6 após validar compatibilidade (ESM, decorators) | Antes da Fase 11 |
| P2 | `deepmerge-ts < 8` (alerta *high*) via CLI do Prisma (`@prisma/config`): **risco aceito** — só é usado ao carregar a configuração do próprio CLI a partir de arquivos do repositório; nunca recebe entrada de usuário. Some com P1. CI bloqueia apenas *critical*. | P1 |
| P3 | Geração do OpenAPI e do `packages/api-client` | Fase 3 (junto da web) |
| P4 | Fila BullMQ (e-mails com retentativa, outbox) e worker | Fase 4 (notificações) |
| P5 | MFA (TOTP) para administradores — coluna já criada | Fase 10 |
| P6 | Exclusão de conta pelo app (`DELETE /me`) e exportação LGPD | Fase 4 (exigência das lojas) / Fase 10 |
| P7 | Checagem de senha contra base de vazamentos (k-anonimato) | Fase 10 |
| P8 | `docker compose up` completo não executado neste ambiente (Docker Hub limitou downloads: HTTP 429). Imagem da API, migrations e saúde foram validadas com Postgres/Redis locais. | Validar na máquina do time/CI |
| P9 | Tamanho da imagem (734 MB): otimizar com `prisma generate` para engine específica e remoção do CLI do runtime | Fase 11 |
| P10 | Provisionamento dos papéis de banco em produção (`anota_owner`, `anota_app`, `anota_system`) no provedor escolhido | Fase 11 |

## 6. Como executar localmente

```bash
pnpm install
```

```bash
bash infrastructure/docker/postgres/init-roles.sh   # ou: docker compose up -d postgres redis mailpit
```

```bash
cp apps/api/.env.example apps/api/.env && pnpm --filter @anota/api keys:generate >> apps/api/.env
```

```bash
pnpm --filter @anota/domain build && pnpm --filter @anota/api db:migrate:deploy && pnpm --filter @anota/api db:seed
```

```bash
pnpm --filter @anota/api bootstrap:org -- --name "Anota Plantão" --slug anota-plantao --admin-email voce@empresa.com.br --project-start 2027-01-01
```

```bash
pnpm --filter @anota/api dev
```

Testes:

```bash
pnpm turbo run lint typecheck test test:e2e
```

## 7. Próxima etapa

**Fase 2 — Design System**: tokens (`packages/design-tokens`) para Tailwind e NativeWind, identidade visual própria (paleta, tipografia com números tabulares, modo claro/escuro), componentes base web (shadcn/ui) e mobile, layouts e navegação por perfil. A proposta visual será apresentada para aprovação antes da implementação das telas.
