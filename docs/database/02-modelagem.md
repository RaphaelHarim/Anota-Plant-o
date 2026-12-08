# 4. Modelagem do banco de dados

PostgreSQL 16 + Prisma ORM. Convenções:

- Tabelas em `snake_case` plural; modelos Prisma em `PascalCase` singular (`@@map`).
- PK `id uuid` (v7). `created_at`, `updated_at` em todas; `deleted_at` (soft delete) apenas onde faz sentido (CRM, campanhas). **Tabelas financeiras nunca são apagadas.**
- Toda tabela de negócio tem `organization_id NOT NULL` + índice começando por `organization_id`.
- Valores monetários: `*_cents bigint` + `currency char(3) default 'BRL'`.
- Enums do Postgres para estados; transições validadas em `packages/domain` (máquinas de estado) e no service.

> **Implementação (Fase 1):** tabelas de identidade, acesso, termos, consentimentos e auditoria estão em `apps/api/prisma/schema.prisma` e nas migrations `init` e `security_rls`. Ajustes em relação ao planejamento: papéis de sistema são globais (sem `organization_id`); refresh tokens ficam em `refresh_tokens` (uma linha por token, agrupadas por sessão) para rotação e detecção de reuso.

### Papéis de banco

| Papel | Uso | Privilégios |
|---|---|---|
| `anota_owner` | Migrations e seed do catálogo | Dono das tabelas; sujeito a `FORCE ROW LEVEL SECURITY` (não enxerga dados de tenant) |
| `anota_app` | Toda requisição de negócio | DML mínimo por tabela; **sujeito a RLS**; sem acesso a `refresh_tokens` e `password_resets`; `audit_logs` e `commercial_terms` só `SELECT/INSERT` |
| `anota_system` | Login, refresh, convites, recuperação de senha, bootstrap | `BYPASSRLS`, sem DDL e sem `DELETE` |

## 4.1 Estratégia multi-tenant

Modelo **banco compartilhado, esquema compartilhado, coluna `organization_id`**, com defesa em profundidade:

1. **Token**: o access token carrega `org` (organização ativa). O backend nunca aceita `organizationId` vindo do corpo/query para escopo.
2. **Aplicação**: extensão do Prisma Client injeta `organization_id` em todo `where`/`create`; o repositório base não expõe client sem escopo (exceto módulos de plataforma explicitamente marcados).
3. **Banco (RLS)**: Row Level Security ativo nas tabelas de tenant, com política `organization_id = current_setting('app.org_id')::uuid`. Cada requisição roda em transação com `SET LOCAL app.org_id`. O usuário de banco da aplicação **não** é dono das tabelas e não tem `BYPASSRLS`.
4. **Integridade cruzada**: FKs compostas `(organization_id, id)` nas relações principais — impossível, no nível do banco, uma ação apontar para campanha de outra organização.
5. **Testes**: suíte automatizada que cria duas organizações e tenta ler/alterar/referenciar dados da outra em **todos** os endpoints.

## 4.2 ERD (entidades principais)

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ MEMBERSHIPS : possui
  USERS ||--o{ MEMBERSHIPS : participa
  ROLES ||--o{ MEMBERSHIPS : define
  ROLES ||--o{ ROLE_PERMISSIONS : concede
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : em
  USERS ||--o{ SESSIONS : abre
  ORGANIZATIONS ||--o{ INVITATIONS : envia
  ORGANIZATIONS ||--o{ COMMERCIAL_TERMS : versiona

  ORGANIZATIONS ||--o{ INFLUENCERS : cadastra
  INFLUENCERS ||--o{ SOCIAL_PROFILES : tem
  INFLUENCERS ||--o{ CRM_ACTIVITIES : historico
  USERS |o--o| INFLUENCERS : "acessa portal"

  ORGANIZATIONS ||--o{ CAMPAIGNS : planeja
  CAMPAIGNS ||--o{ CAMPAIGN_INFLUENCERS : contrata
  INFLUENCERS ||--o{ CAMPAIGN_INFLUENCERS : participa
  CAMPAIGN_INFLUENCERS ||--o{ ACTIONS : entrega
  ACTIONS ||--o{ BRIEFINGS : orienta
  ACTIONS ||--o{ CONTENT_VERSIONS : versiona
  CONTENT_VERSIONS ||--o{ FILES : anexa
  APPROVALS }o--|| ACTIONS : sobre

  ACTIONS ||--o{ TRACKING_LINKS : gera
  INFLUENCERS ||--o{ COUPONS : recebe
  TRACKING_LINKS ||--o{ TRACKING_EVENTS : registra

  INTEGRATIONS ||--o{ WEBHOOK_EVENTS : recebe
  SUBSCRIPTIONS ||--o{ SALES : cobra
  SALES ||--o{ REFUNDS : estorna
  SALES }o--o| INFLUENCERS : "atribuida a"
  SALES ||--o{ COMMISSIONS : gera
  REFUNDS ||--o{ COMMISSIONS : reverte

  ACTIONS ||--o| ACTION_FEES : "gera cache"
  INFLUENCERS ||--o{ PAYMENTS : recebe
  PAYMENTS ||--o{ PAYMENT_ITEMS : compoe
  PAYMENT_ITEMS }o--o| COMMISSIONS : liquida
  PAYMENT_ITEMS }o--o| ACTION_FEES : liquida
  ORGANIZATIONS ||--o{ EXPENSES : lanca

  ORGANIZATIONS ||--o{ REPORTS : gera
  ORGANIZATIONS ||--o{ AI_REQUESTS : consome
  USERS ||--o{ NOTIFICATIONS : recebe
  USERS ||--o{ DEVICES : registra
  ORGANIZATIONS ||--o{ AUDIT_LOGS : audita
```

## 4.3 Dicionário de entidades

### Identidade e acesso

| Tabela | Campos-chave | Observações |
|---|---|---|
| `organizations` | `name`, `slug` (único), `status`, `timezone`, `settings jsonb` | Tenant. Primeiro: Anota Plantão |
| `users` | `email` (único, citext), `password_hash` (argon2id), `name`, `status`, `email_verified_at`, `mfa_secret_enc` | Global — um usuário pode pertencer a várias organizações |
| `memberships` | `organization_id`, `user_id`, `role_id`, `status` | Único `(organization_id, user_id)` |
| `roles` | `organization_id` (null = papel de sistema), `key` (`ADMIN`, `MANAGER`, `CLIENT`, `INFLUENCER`), `name` | Papéis de sistema não editáveis; papéis customizados no futuro |
| `permissions` | `key` (ex.: `campaign.create`, `payment.approve`) | Catálogo fixo, versionado em seed |
| `role_permissions` | `role_id`, `permission_id`, `scope` (`ALL` \| `OWN`) | `OWN` = somente registros vinculados ao próprio influenciador |
| `sessions` | `user_id`, `organization_id`, `refresh_token_hash`, `family_id`, `rotated_from_id`, `device_info`, `ip_hash`, `expires_at`, `revoked_at`, `revoke_reason` | Rotação de refresh e detecção de reuso |
| `invitations` | `organization_id`, `email`, `role_id`, `influencer_id?`, `token_hash`, `expires_at`, `accepted_at`, `invited_by` | Cadastro somente por convite |
| `password_resets` | `user_id`, `token_hash`, `expires_at`, `used_at` | Token de uso único, 30 min |
| `commercial_terms` | `organization_id`, `effective_from`, `effective_to`, `management_fee_cents`, `fee_per_action_cents`, `commission_rate_bps` (2000 = 20%), `subscription_goal`, `creators_per_month`, `actions_per_creator`, `attribution_window_days`, `commission_hold_days`, `cac_includes_commissions` | Versionado; nunca editado após uso |

### CRM e operação

| Tabela | Campos-chave | Observações |
|---|---|---|
| `influencers` | `user_id?` (único), `display_name`, `legal_name_enc`, `document_enc` (CPF/CNPJ), `document_hash` (busca/único), `email`, `phone_enc`, `pix_key_enc`, `city`, `state`, `niche`, `pipeline_stage` (`PROSPECT`→`CONTACTED`→`NEGOTIATING`→`APPROVED_BY_CLIENT`→`CONTRACTED`→`INACTIVE`/`REJECTED`), `rating`, `tags[]`, `consent_at` | Campos sensíveis criptografados (AES-256-GCM, chave via KMS/secret) |
| `social_profiles` | `influencer_id`, `platform` (INSTAGRAM, TIKTOK, YOUTUBE, …), `handle`, `url`, `followers`, `avg_engagement_bps`, `measured_at` | Histórico por medição |
| `crm_activities` | `influencer_id`, `type` (nota, ligação, e-mail, mudança de estágio), `body`, `author_id` | Histórico do CRM |
| `campaigns` | `name`, `reference_month` (date, dia 1), `status` (`DRAFT`,`PLANNED`,`ACTIVE`,`CLOSED`), `objective`, `budget_cents`, `terms_id` | Único `(organization_id, reference_month)` para campanhas mensais |
| `campaign_influencers` | `campaign_id`, `influencer_id`, `status` (`PROPOSED`,`CLIENT_APPROVED`,`CONTRACTED`,`CANCELED`), `agreed_fee_cents`, `agreed_commission_bps` | **Snapshot** dos valores contratados; único `(campaign_id, influencer_id)` |
| `actions` | `campaign_influencer_id`, `title`, `format` (REELS, STORIES, TIKTOK, …), `due_at`, `status` (ver máquina abaixo), `published_url`, `published_at`, `verified_by`, `verified_at` | 1 creator × 1 ação × 12 meses = 120 |
| `briefings` | `action_id`, `version`, `status` (`DRAFT`,`PENDING_APPROVAL`,`APPROVED`,`CHANGES_REQUESTED`), `content jsonb` (objetivo, mensagens-chave, CTA, proibições, ganchos), `ai_request_id?`, `author_id` | Versões imutáveis após envio |
| `content_versions` | `action_id`, `version`, `caption`, `status`, `submitted_by`, `submitted_at` | Único `(action_id, version)` |
| `files` | `owner_type`, `owner_id`, `storage_key`, `mime`, `size_bytes`, `checksum_sha256`, `status` (`PENDING_UPLOAD`,`READY`,`QUARANTINED`), `duration_ms?`, `width?`, `height?`, `uploaded_by` | Bucket privado |
| `approvals` | `subject_type` (`CREATOR_SELECTION`,`BRIEFING`,`CONTENT_VERSION`), `campaign_influencer_id?`, `briefing_id?`, `content_version_id?`, `decision` (`APPROVED`,`CHANGES_REQUESTED`,`REJECTED`), `comment`, `decided_by`, `decided_at` | CHECK: exatamente uma FK preenchida conforme `subject_type`. Append-only = histórico de aprovações |

Máquina de estados de `actions`:

```
PLANNED → BRIEFING → IN_PRODUCTION → IN_REVIEW ⇄ CHANGES_REQUESTED
        → APPROVED → PUBLISHED → VERIFIED
(qualquer estado não final) → CANCELED
```
O cachê é gerado quando a ação chega a `VERIFIED` (publicação conferida por gestor). Ver decisão D5.

### Rastreamento

| Tabela | Campos-chave | Observações |
|---|---|---|
| `tracking_links` | `code` (único global, curto), `action_id?`, `influencer_id`, `destination_url`, `utm_source/medium/campaign/content/term`, `active` | Redirecionador resolve por `code` |
| `tracking_events` | `tracking_link_id`, `type` (`CLICK`,`LANDING_VIEW`,`INSTALL`,`SIGNUP`), `occurred_at`, `ip_hash` (salt diário), `user_agent_family`, `is_bot`, `is_valid`, `click_id` | **Particionada por mês** (alto volume); sem IP bruto |
| `coupons` | `code` (único por organização), `influencer_id`, `campaign_id?`, `external_id?`, `discount_type`, `valid_from`, `valid_to`, `active` | Sincronizado com a API do Anota Plantão, se suportado |

"Clique válido" (padrão, configurável): não-bot + deduplicado por `(link, ip_hash, user_agent)` em 30 min.

### Vendas e integração

| Tabela | Campos-chave | Observações |
|---|---|---|
| `integrations` | `provider` (`ANOTA_PLANTAO`, `AI_*`, `EMAIL`, …), `status`, `config jsonb`, `credentials_enc`, `webhook_secret_enc`, `last_success_at`, `last_error_at`, `last_error` | Base do painel de saúde |
| `webhook_events` | `integration_id`, `external_event_id`, `event_type`, `payload jsonb`, `signature_valid`, `received_at`, `status` (`RECEIVED`,`PROCESSED`,`FAILED`,`IGNORED`), `attempts`, `error` | Único `(integration_id, external_event_id)` = idempotência |
| `subscriptions` | `external_id`, `external_customer_ref_hash`, `plan`, `status` (`ACTIVE`,`CANCELED`,`PAST_DUE`,`EXPIRED`), `started_at`, `canceled_at`, `influencer_id?`, `attribution_method` (`COUPON`,`LINK`,`UTM`,`MANUAL`), `attribution_event_id?`, `is_new_customer` | Sem nome/e-mail do assinante (minimização) |
| `sales` | `subscription_id?`, `external_id` (único por org), `kind` (`INITIAL`,`RENEWAL`,`ONE_TIME`), `gross_cents`, `fees_cents`, `net_cents`, `status` (`PENDING`,`PAID`,`REFUNDED`,`CHARGEBACK`,`CANCELED`), `paid_at`, `influencer_id?`, `coupon_id?`, `source` (`WEBHOOK`,`RECONCILIATION`,`MANUAL_IMPORT`), `is_test` | `is_test = true` nunca entra em métricas e é bloqueado em produção |
| `refunds` | `sale_id`, `external_id`, `type` (`REFUND`,`CHARGEBACK`), `amount_cents`, `occurred_at` | Gera reversão de comissão |
| `sales_imports` | `file_id`, `status`, `rows_total`, `rows_ok`, `rows_error`, `approved_by` | Contingência auditada enquanto não houver API |

### Financeiro

| Tabela | Campos-chave | Observações |
|---|---|---|
| `commissions` | `influencer_id`, `sale_id?`, `refund_id?`, `kind` (`ACCRUAL`,`REVERSAL`,`ADJUSTMENT`), `base_cents`, `rate_bps`, `amount_cents` (pode ser negativo), `status` (`ON_HOLD`,`AVAILABLE`,`PAID`), `available_at`, `terms_id` | **Ledger imutável**. Único `(sale_id, kind)` para `ACCRUAL` |
| `action_fees` | `action_id` (único), `influencer_id`, `amount_cents`, `status` (`PENDING`,`AVAILABLE`,`PAID`,`CANCELED`) | Cachê de R$100 com snapshot do valor contratado |
| `payments` | `influencer_id`, `period`, `total_cents`, `status` (`DRAFT`,`APPROVED`,`PAID`,`CANCELED`), `method` (`PIX`,`TED`), `paid_at`, `receipt_file_id`, `invoice_file_id` (NF do creator), `approved_by`, `paid_by` | Pagamento é **registrado**, nunca executado automaticamente. Aprovação e baixa exigem usuários com permissão (segregação de funções configurável) |
| `payment_items` | `payment_id`, `commission_id?`, `action_fee_id?`, `amount_cents` | Cada lançamento liquidado uma única vez (únicos parciais) |
| `expenses` | `category` (`MANAGEMENT_FEE`,`TOOLS`,`ADS`,`AI`,`OTHER`), `description`, `amount_cents`, `competence_month`, `due_at`, `paid_at`, `status`, `counts_as_investment` | Gestão de R$500/mês gerada a partir dos termos comerciais |

### Plataforma

| Tabela | Campos-chave |
|---|---|
| `reports` | `type`, `format` (`PDF`,`XLSX`,`CSV`), `filters jsonb`, `status`, `file_id`, `requested_by`, `expires_at` |
| `ai_requests` | `user_id`, `feature` (`BRIEFING`,`SCRIPT`,`HOOKS`,`CTA`,`STORIES`,`ANALYSIS`,`COMPARISON`,`RECOMMENDATION`,`EXEC_REPORT`), `provider`, `model`, `input_tokens`, `output_tokens`, `cost_micros`, `latency_ms`, `status`, `prompt_hash`, `output jsonb`, `accepted_by?`, `accepted_at?` |
| `ai_settings` | `provider`, `model`, `credentials_enc`, `monthly_budget_cents`, `enabled_features[]` |
| `notifications` | `user_id`, `type`, `title`, `body`, `data jsonb`, `read_at`, `channels_sent[]` |
| `notification_preferences` | `user_id`, `type`, `in_app`, `push`, `email` |
| `devices` | `user_id`, `platform`, `push_token`, `app_version`, `last_seen_at`, `revoked_at` |
| `outbox_events` | `type`, `payload`, `status`, `attempts`, `available_at` |
| `audit_logs` | `actor_user_id`, `action`, `entity_type`, `entity_id`, `before jsonb`, `after jsonb` (campos sensíveis mascarados), `ip_hash`, `request_id`, `occurred_at` — append-only (sem UPDATE/DELETE via trigger/permissão) |
| `consents` | `user_id`/`influencer_id`, `purpose`, `version`, `granted_at`, `revoked_at` |
| `feature_flags` | `key`, `enabled` |

## 4.4 Índices principais

- `(organization_id, ...)` como prefixo de todos os índices de tenant.
- `actions (organization_id, status, due_at)` — painéis de prazos.
- `tracking_events (tracking_link_id, occurred_at)` em partições mensais.
- `sales (organization_id, influencer_id, paid_at)`, `sales (organization_id, external_id) UNIQUE`.
- `commissions (organization_id, influencer_id, status)`.
- `webhook_events (integration_id, external_event_id) UNIQUE`, `(status, received_at)`.
- `notifications (user_id, read_at)` parcial `WHERE read_at IS NULL`.
- `audit_logs (organization_id, entity_type, entity_id, occurred_at)`.

## 4.5 Migrations e dados

- `prisma migrate` para DDL; SQL manual dentro da migration para RLS, partições, CHECKs e triggers que o Prisma não expressa.
- Toda migration revisada e aplicada primeiro em homologação; migrations destrutivas em duas etapas (expand → contract).
- `seed.ts` cria apenas: catálogo de permissões, papéis de sistema e, **somente em dev/homologação**, uma organização de demonstração com dados claramente fictícios (nomes "Creator Demo 01", sem CPF real). Nenhuma venda simulada em produção.
