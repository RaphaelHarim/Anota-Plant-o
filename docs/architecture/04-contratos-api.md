# 7. Contratos iniciais da API

## 7.1 Convenções

| Tema | Regra |
|---|---|
| Base | `https://api.<dominio>/v1` |
| Formato | JSON UTF-8; datas ISO-8601 UTC; dinheiro como `{ "amountCents": 10000, "currency": "BRL" }` |
| Autenticação | `Authorization: Bearer <access>` (mobile) ou cookie de sessão + header CSRF (web) |
| Tenant | Derivado do token (`org`). **Não existe** parâmetro de organização nas rotas de negócio |
| Paginação | Cursor: `?limit=50&cursor=<opaque>` → `{ data: [], nextCursor: string \| null }` |
| Filtros/ordenação | `?status=ACTIVE&sort=-dueAt` (lista fechada por recurso, validada) |
| Idempotência | `Idempotency-Key` obrigatório em POSTs financeiros e de upload; resposta repetida por 24 h |
| Concorrência | `ETag`/`If-Match` em edições de briefings, termos e pagamentos (evita sobrescrita) |
| Erros | `application/problem+json`: `{ type, title, status, code, detail, errors[] }` |
| Rate limit | Headers `RateLimit-*`; 429 com `Retry-After` |
| Versionamento | Quebra de contrato → `/v2`. Mobile envia `X-App-Version`; API pode responder `426` exigindo atualização |

Exemplo de erro:

```json
{
  "type": "https://docs.<dominio>/errors/validation",
  "title": "Dados inválidos",
  "status": 422,
  "code": "VALIDATION_FAILED",
  "errors": [{ "path": "dueAt", "code": "DATE_IN_PAST", "message": "O prazo deve ser futuro" }]
}
```

## 7.2 Endpoints por módulo (primeira versão do contrato)

### Auth e sessão
| Método | Rota | Descrição |
|---|---|---|
| POST | `/auth/login` | Login (retorna tokens ou seleção de organização) |
| POST | `/auth/select-organization` | Escolhe organização ativa |
| POST | `/auth/switch-organization` | Troca de organização com sessão ativa |
| POST | `/auth/refresh` | Rotação do refresh token |
| POST | `/auth/logout` | Revoga sessão atual |
| POST | `/auth/password/forgot` · `/auth/password/reset` | Recuperação de senha |
| GET | `/auth/invitations/:token` · POST `/auth/invitations/:token/accept` | Aceitar convite |
| GET | `/me` | Usuário, organização ativa, papel, permissões efetivas, `influencerId` |
| GET/DELETE | `/me/sessions` · `/me/sessions/:id` | Dispositivos conectados |
| DELETE | `/me` | Solicitação de exclusão da conta (exigência Apple/LGPD) |

### Organização, usuários, termos
| Método | Rota |
|---|---|
| GET/PATCH | `/organization` |
| GET/POST | `/commercial-terms` (POST cria nova versão vigente a partir de uma data) |
| GET | `/users` · PATCH `/users/:id` (papel/status) |
| GET/POST/DELETE | `/invitations` |

### CRM
| Método | Rota |
|---|---|
| GET/POST | `/influencers` (filtros: `stage`, `niche`, `platform`, `q`) |
| GET/PATCH/DELETE | `/influencers/:id` |
| POST | `/influencers/:id/stage` (`{ stage, note }`) |
| GET/POST | `/influencers/:id/activities` |
| GET/POST/PATCH | `/influencers/:id/social-profiles` |

### Campanhas, ações, briefings, conteúdo, aprovações
| Método | Rota |
|---|---|
| GET/POST | `/campaigns` · POST `/campaigns/plan-year` (gera as 12 campanhas mensais a partir dos termos) |
| GET/PATCH | `/campaigns/:id` |
| GET/POST | `/campaigns/:id/influencers` (propor creators) |
| GET/POST | `/actions` (filtros: `campaignId`, `influencerId`, `status`, `dueBefore`) |
| GET/PATCH | `/actions/:id` · POST `/actions/:id/transition` (`{ to, note }`) |
| POST | `/actions/:id/publication` (`{ url }`) · POST `/actions/:id/verify` |
| GET/POST | `/actions/:id/briefings` · PATCH `/briefings/:id` · POST `/briefings/:id/submit` |
| POST | `/files/uploads` → URL pré-assinada (multipart para vídeos) · POST `/files/:id/complete` |
| GET/POST | `/actions/:id/content-versions` |
| GET | `/approvals/pending` · GET `/approvals?subjectType=&subjectId=` (histórico) |
| POST | `/approvals` (`{ subjectType, subjectId, decision, comment }`) |
| GET | `/calendar?from=&to=` (prazos, publicações, campanhas) |

### Rastreamento
| Método | Rota |
|---|---|
| GET/POST/PATCH | `/tracking-links` |
| GET/POST/PATCH | `/coupons` |
| GET | `/tracking/stats?groupBy=influencer\|action\|day&from=&to=` |
| GET | `https://go.<dominio>/c/:code` — **público**, registra clique e redireciona (302) |

### Vendas, integração
| Método | Rota |
|---|---|
| GET | `/sales` · `/subscriptions` · `/refunds` |
| POST | `/sales/imports` (CSV) · POST `/sales/imports/:id/approve` |
| POST | `/sales/:id/attribution` (atribuição manual com justificativa, auditada) |
| POST | `/webhooks/anota-plantao` — **público**, validado por assinatura |
| GET | `/integrations` · `/integrations/:id/health` · `/integrations/:id/events` |
| POST | `/integrations/:id/test` · `/integrations/:id/reconcile` · `/webhook-events/:id/retry` |

### Financeiro e métricas
| Método | Rota |
|---|---|
| GET | `/finance/summary?from=&to=` (receita bruta/recebida/líquida, investimento, CAC, ROI, meta) |
| GET | `/commissions` · POST `/commissions/adjustments` (Admin, justificativa obrigatória) |
| GET | `/action-fees` |
| GET/POST | `/expenses` · PATCH `/expenses/:id` |
| GET/POST | `/payments` (rascunho a partir de lançamentos disponíveis) |
| POST | `/payments/:id/approve` · `/payments/:id/mark-paid` (com comprovante) · `/payments/:id/cancel` |
| GET | `/me/statement` (extrato do influenciador: cachês, comissões, pagamentos) |
| GET | `/metrics/influencers` (ranking: cliques válidos, conversão, assinaturas, receita, CAC por creator) |

### Relatórios, IA, notificações, auditoria
| Método | Rota |
|---|---|
| POST | `/reports` (`{ type, format, filters }`) → 202 + job · GET `/reports/:id` (URL assinada quando pronto) |
| POST | `/ai/generate` (`{ feature, context: { actionId?, campaignId? }, instructions? }`) → rascunho |
| POST | `/ai/requests/:id/accept` (aplica rascunho a um briefing — ação humana) |
| GET | `/ai/usage?month=` · GET/PUT `/ai/settings` |
| GET | `/notifications` · POST `/notifications/:id/read` · POST `/notifications/read-all` |
| GET/PUT | `/notification-preferences` · POST/DELETE `/devices` (token push) |
| GET | `/audit-logs` |
| GET | `/health/live` · `/health/ready` (infra) |

## 7.3 Exemplos de payload

`POST /v1/approvals`
```json
{
  "subjectType": "CONTENT_VERSION",
  "subjectId": "0193f0c2-...",
  "decision": "CHANGES_REQUESTED",
  "comment": "Trocar o CTA final pelo cupom do creator."
}
```
Resposta `201`:
```json
{
  "id": "0193f0c9-...",
  "subjectType": "CONTENT_VERSION",
  "decision": "CHANGES_REQUESTED",
  "decidedBy": { "id": "...", "name": "Cliente Demo" },
  "decidedAt": "2027-01-15T13:02:11Z",
  "action": { "id": "...", "status": "CHANGES_REQUESTED" }
}
```

`GET /v1/finance/summary?from=2027-01-01&to=2027-01-31`
```json
{
  "period": { "from": "2027-01-01", "to": "2027-01-31" },
  "revenue": {
    "gross": { "amountCents": 0, "currency": "BRL" },
    "received": { "amountCents": 0, "currency": "BRL" },
    "net": { "amountCents": 0, "currency": "BRL" },
    "attributedNet": { "amountCents": 0, "currency": "BRL" }
  },
  "investment": {
    "managementFee": { "amountCents": 50000, "currency": "BRL" },
    "actionFees": { "amountCents": 100000, "currency": "BRL" },
    "commissions": { "amountCents": 0, "currency": "BRL" },
    "other": { "amountCents": 0, "currency": "BRL" },
    "total": { "amountCents": 150000, "currency": "BRL" }
  },
  "metrics": {
    "validClicks": 0,
    "attributedPaidSubscriptions": 0,
    "conversionRatePct": null,
    "cac": null,
    "roiPct": -100.0,
    "goal": { "target": 1000, "achieved": 0, "pct": 0.0 }
  },
  "dataFreshness": { "salesSource": "NOT_CONNECTED", "lastSyncAt": null }
}
```
> `dataFreshness` deixa explícito na interface quando as vendas ainda não estão conectadas — o painel nunca exibe números inventados.

## 7.4 Porta do provedor de vendas (contrato interno)

```ts
// apps/api/src/integrations/sales-provider.port.ts
export interface SalesProvider {
  readonly key: 'ANOTA_PLANTAO';
  verifyWebhook(headers: Record<string, string>, rawBody: Buffer): WebhookVerification;
  parseWebhook(rawBody: Buffer): NormalizedSalesEvent[];   // venda, assinatura, cancelamento, reembolso, estorno
  listTransactions(range: { from: Date; to: Date }, cursor?: string): Promise<Page<NormalizedSalesEvent>>;
  upsertCoupon?(coupon: CouponSpec): Promise<{ externalId: string }>;
  healthCheck(): Promise<HealthResult>;
}
```
O domínio consome apenas `NormalizedSalesEvent`; o formato real do Anota Plantão fica isolado no adaptador.
