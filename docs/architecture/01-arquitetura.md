# 1–3. Arquitetura, estrutura do monorepo e diagrama de componentes

## 1. Visão geral da arquitetura

Arquitetura **monólito modular** no backend (NestJS) + **dois frontends nativos de cada plataforma** (Next.js para web, Expo/React Native para Android/iOS) + **worker assíncrono** (BullMQ), todos sobre um PostgreSQL e um Redis centrais.

Por que monólito modular e não microsserviços:

- Uma equipe pequena, um domínio coeso e transações financeiras que precisam de consistência forte (venda → atribuição → comissão) — microsserviços adicionariam rede, consistência eventual e custo operacional sem benefício agora.
- Os módulos têm fronteiras explícitas (cada um com seu controller, service, repositório e eventos). Se um módulo precisar escalar separadamente (ex.: redirecionador de links), ele pode ser extraído sem reescrita.

### Princípios

1. **O backend é a única fonte de verdade** para regras de negócio, permissões e cálculos financeiros. Frontends exibem; não decidem.
2. **Contratos compartilhados**: schemas Zod em `packages/domain` geram tipos TypeScript, validam no backend e nos formulários, e alimentam o OpenAPI.
3. **Tenant sempre derivado do token**, nunca de parâmetro enviado pelo cliente.
4. **Integrações externas atrás de portas (interfaces)**: `SalesProvider`, `AIProvider`, `StorageProvider`, `EmailProvider`, `PushProvider`. Trocar fornecedor = novo adaptador.
5. **Dados financeiros são append-only**: correções viram novos lançamentos, nunca `UPDATE` em valores já registrados.
6. **Toda ação sensível passa por humano**: IA sugere; aprovação, publicação e pagamento exigem ação explícita de usuário autorizado.

## 2. Estrutura do monorepo

Ferramentas: **pnpm workspaces + Turborepo** (cache de build/test, pipelines por pacote).

```
anota-plantao/
├── apps/
│   ├── api/                      # NestJS — REST API + webhooks
│   │   ├── src/
│   │   │   ├── main.ts           # bootstrap HTTP
│   │   │   ├── worker.ts         # bootstrap do worker BullMQ (mesma imagem, outro comando)
│   │   │   ├── app.module.ts
│   │   │   ├── common/           # filtros de erro, pipes Zod, decorators, paginação
│   │   │   ├── guards/           # JwtAuthGuard, PermissionsGuard, TenantGuard
│   │   │   ├── interceptors/     # auditoria, logging, idempotência
│   │   │   ├── prisma/           # PrismaService + extensão de tenant + RLS
│   │   │   ├── modules/
│   │   │   │   ├── auth/         # login, refresh, convites, recuperação de senha, sessões
│   │   │   │   ├── organizations/
│   │   │   │   ├── users/        # usuários, memberships, papéis
│   │   │   │   ├── influencers/  # CRM + perfis sociais + pipeline
│   │   │   │   ├── campaigns/    # campanhas mensais + creators contratados
│   │   │   │   ├── actions/      # 120 ações, prazos, status
│   │   │   │   ├── briefings/
│   │   │   │   ├── content/      # versões de conteúdo + uploads
│   │   │   │   ├── approvals/
│   │   │   │   ├── tracking/     # links, cupons, eventos, redirecionador
│   │   │   │   ├── sales/        # vendas, assinaturas, reembolsos, atribuição
│   │   │   │   ├── finance/      # comissões, cachês, despesas, pagamentos, métricas
│   │   │   │   ├── reports/      # PDF, XLSX, CSV (gerados no worker)
│   │   │   │   ├── intelligence/ # Anota Intelligence (IA)
│   │   │   │   ├── integrations/ # configuração, saúde, webhooks recebidos
│   │   │   │   ├── notifications/# in-app, push, e-mail, preferências
│   │   │   │   ├── files/        # URLs pré-assinadas, metadados
│   │   │   │   ├── audit/
│   │   │   │   └── privacy/      # consentimentos, exportação e exclusão (LGPD)
│   │   │   ├── integrations/     # ADAPTADORES externos (portas → implementações)
│   │   │   │   ├── anota-plantao/  # SalesProvider (aguardando documentação)
│   │   │   │   ├── ai/             # anthropic, openai, ...
│   │   │   │   ├── storage/        # S3-compatível
│   │   │   │   ├── email/          # provedor transacional
│   │   │   │   └── push/           # Expo Push
│   │   │   └── jobs/             # processadores BullMQ (filas)
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/
│   │   │   └── seed.ts           # SOMENTE dados fictícios de demonstração
│   │   └── test/                 # e2e de API (Jest + Supertest) e testes de isolamento
│   │
│   ├── web/                      # Next.js (App Router)
│   │   ├── app/
│   │   │   ├── (auth)/           # login, convite, recuperar senha
│   │   │   ├── (admin)/          # Administrador e Gestor
│   │   │   ├── (client)/         # Cliente
│   │   │   └── (creator)/        # Influenciador
│   │   ├── components/           # shadcn/ui + componentes do design system
│   │   ├── features/             # telas por módulo (campaigns, finance, ...)
│   │   ├── hooks/
│   │   └── services/             # sessão, query client
│   │
│   └── mobile/                   # Expo + Expo Router
│       ├── app/
│       │   ├── (auth)/
│       │   ├── (admin)/(tabs)/
│       │   ├── (client)/(tabs)/
│       │   └── (creator)/(tabs)/
│       ├── components/
│       ├── features/
│       ├── hooks/
│       ├── services/             # SecureStore, push, upload resumível
│       └── assets/               # ícone, splash
│
├── packages/
│   ├── domain/                   # Zod schemas, tipos, enums, máquinas de estado,
│   │                             # regras de negócio puras (comissão, CAC, ROI, dinheiro)
│   ├── api-client/               # cliente HTTP tipado (gerado do OpenAPI) + hooks TanStack Query
│   ├── design-tokens/            # cores, tipografia, espaçamentos, raios → Tailwind (web) e NativeWind (mobile)
│   └── config/                   # tsconfig, eslint, prettier compartilhados
│
├── infrastructure/
│   ├── docker/                   # Dockerfiles (api/worker, web)
│   ├── deployment/               # IaC / blueprints do provedor, scripts
│   └── monitoring/               # dashboards, alertas
│
├── docs/                         # esta documentação
├── .github/workflows/            # CI/CD
├── docker-compose.yml            # postgres, redis, minio, mailpit, api, worker
├── turbo.json
├── pnpm-workspace.yaml
└── package.json
```

### Decisões sobre compartilhamento

- **Compartilhado**: tipos, schemas de validação, enums, máquinas de estado, fórmulas financeiras, cliente de API, hooks de dados, tokens de design.
- **Não compartilhado**: componentes visuais. Web usa shadcn/ui (DOM); mobile usa componentes React Native com NativeWind. Ambos consomem os mesmos tokens, garantindo a mesma identidade sem forçar abstrações frágeis.
- Simplificação em relação à estrutura sugerida: `types`, `validations` e `business-rules` foram unidos em `packages/domain`, porque os tipos são inferidos dos próprios schemas Zod — separá-los criaria duplicação.

## 3. Diagrama de componentes

```mermaid
flowchart LR
  subgraph Clientes
    WEB["Web — Next.js<br/>admin · cliente · creator"]
    ANDR["App Android — Expo"]
    IOS["App iOS — Expo"]
  end

  subgraph Borda
    CDN["CDN / HTTPS / WAF"]
    REDIR["Redirecionador de links<br/>go.dominio/c/:code"]
  end

  subgraph Backend
    API["API NestJS<br/>REST /v1 + OpenAPI"]
    WH["Receptor de webhooks<br/>/v1/webhooks/:provider"]
    WRK["Worker BullMQ<br/>webhooks · reconciliação · relatórios<br/>notificações · IA · comissões"]
  end

  subgraph Dados
    PG[("PostgreSQL<br/>multi-tenant + RLS")]
    RD[("Redis<br/>filas · rate limit · cache")]
    S3[("Object Storage<br/>privado, URLs assinadas")]
  end

  subgraph Externos
    AP["API Anota Plantão<br/>(vendas/assinaturas)"]
    AI["Provedores de IA"]
    MAIL["E-mail transacional"]
    PUSH["Expo Push → FCM / APNs"]
    OBS["Sentry · logs · métricas"]
  end

  WEB --> CDN --> API
  ANDR --> API
  IOS --> API
  ANDR -. upload direto .-> S3
  IOS -. upload direto .-> S3
  WEB -. upload direto .-> S3
  REDIR --> RD
  REDIR --> PG
  AP -- webhooks --> WH
  WH --> PG
  WH --> RD
  API --> PG
  API --> RD
  API --> S3
  RD --> WRK
  WRK --> PG
  WRK --> AP
  WRK --> AI
  WRK --> MAIL
  WRK --> PUSH
  WRK --> S3
  API --> OBS
  WRK --> OBS
```

### Fluxo crítico: da publicação à comissão

```mermaid
sequenceDiagram
  autonumber
  participant C as Creator (app)
  participant API as API
  participant CL as Cliente
  participant U as Usuário final
  participant R as Redirecionador
  participant AP as Anota Plantão
  participant W as Worker

  C->>API: envia vídeo (versão N) via URL pré-assinada
  API->>CL: notifica "conteúdo aguardando aprovação"
  CL->>API: aprova versão N
  C->>API: informa link da publicação
  API->>API: ação = PUBLICADA → gera cachê (R$100) pendente
  U->>R: clica no link do creator
  R->>R: registra clique (IP hash, bot filter) e redireciona com UTM
  U->>AP: assina usando cupom do creator
  AP->>API: webhook "pagamento confirmado" (assinado)
  API->>API: valida assinatura, grava WebhookEvent (idempotente), 202
  API->>W: enfileira processamento
  W->>W: cria Sale, resolve atribuição (cupom > link > UTM)
  W->>W: após carência, lança comissão 20% (ledger)
  AP->>API: webhook "reembolso"
  W->>W: lança estorno de comissão (valor negativo)
```

## 4. Padrões transversais

| Tema | Decisão |
|---|---|
| Validação | Zod (`packages/domain`) via `nestjs-zod`; mesmos schemas no React Hook Form |
| Documentação da API | OpenAPI 3.1 gerado do código; `packages/api-client` gerado dele |
| Erros | `application/problem+json` (RFC 9457) com `code` estável para tradução no front |
| Logs | JSON estruturado (pino), `requestId`, `organizationId`, `userId`; sem dados pessoais em log |
| IDs | UUID v7 (ordenáveis) — não expõem volume e evitam enumeração |
| Datas | `timestamptz` em UTC; exibição em `America/Sao_Paulo` |
| Dinheiro | inteiro em centavos + `currency`; arredondamento *half-even* centralizado em `packages/domain/money` |
| Eventos internos | Outbox transacional → BullMQ (evita perder notificações/efeitos se o processo cair) |
| Idempotência | Header `Idempotency-Key` em POSTs financeiros; chave única `(provider, external_id)` em webhooks |
| Feature flags | Tabela por organização (ex.: habilitar IA, habilitar integração) |
