# Anota Plantão — Plataforma de Influencer Marketing

Plataforma SaaS multiplataforma (Android, iOS e Web) para gerenciar a operação de marketing de influência do Anota Plantão: CRM de creators, campanhas, ações, briefings, aprovações, rastreamento, vendas atribuídas, financeiro, relatórios e inteligência artificial.

## Status

| Fase | Situação |
|---|---|
| 0 — Auditoria e planejamento | ✅ Aprovada (propostas padrão D1–D16) |
| **1 — Fundação** | ✅ Concluída — [relatório](docs/fases/fase-1-fundacao.md) |
| 2 — Design system | ⏳ Próxima |

## Executar localmente

Pré-requisitos: Node 22, pnpm 10, PostgreSQL 16 e Redis 7 (ou Docker). Passo a passo em [docs/fases/fase-1-fundacao.md](docs/fases/fase-1-fundacao.md#6-como-executar-localmente).

```bash
pnpm install
```

```bash
pnpm turbo run lint typecheck test test:e2e
```

## Estrutura

```
apps/api            API NestJS (REST /v1) — autenticação, multi-tenancy, RBAC, auditoria
packages/domain     regras compartilhadas: dinheiro, métricas, RBAC, schemas Zod, termos comerciais
packages/config     tsconfig base
infrastructure/     Dockerfile, script de papéis do PostgreSQL
docs/               arquitetura, banco, segurança, deploy, testes, relatórios de fase
```

## Documentação da Fase 0

| # | Documento |
|---|---|
| — | [Auditoria do ambiente, premissas e riscos](docs/00-auditoria-ambiente.md) |
| 1–3 | [Arquitetura, estrutura do monorepo e diagrama de componentes](docs/architecture/01-arquitetura.md) |
| 4 | [Modelagem do banco (ERD, multi-tenant, dicionário)](docs/database/02-modelagem.md) |
| 5–6 | [Fluxos de autenticação e matriz de permissões](docs/security/03-autenticacao-e-permissoes.md) |
| 7 | [Contratos iniciais da API](docs/architecture/04-contratos-api.md) |
| 8–9 | [Estratégia mobile e web (+ direção do design system)](docs/architecture/05-estrategia-mobile-web.md) |
| 10 | [Estratégia de infraestrutura e deploy](docs/deployment/06-estrategia-deploy.md) |
| 11 | [Plano de testes](docs/07-plano-de-testes.md) |
| 12 | [Cronograma](docs/08-cronograma.md) |
| — | [Segurança, LGPD e governança da IA](docs/security/10-seguranca-lgpd-ia.md) |
| — | [Integração com a API do Anota Plantão (dependência externa)](docs/integrations/anota-plantao-api.md) |
| — | [Decisões de negócio D1–D16 (aprovadas)](docs/09-decisoes-pendentes.md) |

## Stack definida

- **Mobile**: Expo + React Native + TypeScript + Expo Router + NativeWind + TanStack Query
- **Web**: Next.js + React + TypeScript + Tailwind + shadcn/ui + TanStack Query + React Hook Form + Zod + Recharts
- **Backend**: NestJS 11 + TypeScript 5.9 (REST + webhooks) · worker BullMQ (Fase 4)
- **Dados**: PostgreSQL 16 + Prisma 6 (RLS multi-tenant) · Redis 7 · Object Storage S3-compatível
- **Infra**: Docker, GitHub Actions, EAS Build/Submit/Update
- **Testes**: Vitest, Jest, Playwright, Maestro, k6, OWASP ZAP
