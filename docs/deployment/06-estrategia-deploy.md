# 10. Estratégia de infraestrutura e deploy

## 10.1 Ambientes

| Ambiente | Propósito | Dados | Mobile |
|---|---|---|---|
| `local` | Desenvolvimento (Docker Compose) | Seed fictício | Dev client / Expo Go não usado (dev client) |
| `staging` (homologação) | Validação do cliente, testes E2E, revisão de lojas | Fictício + conta demo | Canal EAS `preview`; APK interno + TestFlight |
| `production` | Operação real | Reais | Canal EAS `production`; Google Play + App Store |

Cada ambiente tem banco, Redis, bucket, chaves e credenciais **próprios**. Nenhum segredo no repositório; `.env.example` documenta variáveis.

## 10.2 Topologia recomendada (produção)

Critério: serviços **gerenciados** para reduzir operação de uma equipe pequena, região **São Paulo** quando disponível (latência e LGPD).

| Componente | Recomendação | Alternativa |
|---|---|---|
| API + Worker | Containers (mesma imagem Docker, comandos `api` e `worker`) em AWS ECS Fargate (sa-east-1) | Render / Fly.io / Railway |
| Web (Next.js) | Vercel (região GRU) ou container no mesmo cluster | Container próprio |
| PostgreSQL | AWS RDS PostgreSQL 16 Multi-AZ com PITR | Neon / Supabase (apenas Postgres) / Render |
| Redis | ElastiCache / Upstash (com TLS) | Render Key Value |
| Object storage | S3 (bucket privado, criptografia SSE, versionamento) | Cloudflare R2 |
| Redirecionador de links | Rota leve da própria API atrás de CDN (pode ser extraído para edge depois) | Cloudflare Worker |
| E-mail | Amazon SES ou Resend (domínio com SPF, DKIM, DMARC) | Postmark |
| Push | Expo Push Service → FCM/APNs | — |
| DNS/CDN/WAF | Cloudflare (proxy, TLS, WAF, rate limit de borda) | CloudFront + AWS WAF |
| Segredos | AWS Secrets Manager / variáveis cifradas do provedor | Doppler |
| Observabilidade | Sentry (API, web, mobile), logs JSON → CloudWatch/Better Stack, métricas OpenTelemetry, uptime externo | Grafana Cloud |

> A escolha final do provedor depende de orçamento e contas existentes do cliente (decisão D10). A arquitetura é portável: tudo roda a partir de imagens Docker + Postgres + Redis + S3-compatível.

## 10.3 Docker

> **Implementado (Fase 1):** `infrastructure/docker/api.Dockerfile` com *targets* `runtime` (API) e `migrate` (job de release: `prisma migrate deploy` + catálogo RBAC). Em produção o deploy executa primeiro o job `migrate` com `DATABASE_OWNER_URL` e depois a API com `DATABASE_URL` (anota_app) e `SYSTEM_DATABASE_URL` (anota_system). Os três papéis de banco devem ser provisionados no PostgreSQL gerenciado (ver `infrastructure/docker/postgres/init-roles.sh` como referência).


- `infrastructure/docker/api.Dockerfile`: multi-stage, Node LTS slim, usuário não-root, `pnpm deploy --prod`, `prisma generate`, healthcheck.
- `docker-compose.yml` (local): `postgres`, `redis`, `minio` (S3 local), `mailpit` (e-mail local), `api`, `worker`, `web`.
- Imagens versionadas pelo SHA do commit; escaneadas (Trivy) no CI.

## 10.4 CI/CD (GitHub Actions)

```
PR aberto
 ├─ lint + typecheck (turbo, só pacotes afetados)
 ├─ testes unitários (Vitest/Jest)
 ├─ testes de API com Postgres + Redis de serviço (inclui isolamento multi-tenant)
 ├─ build web + Playwright contra API efêmera
 ├─ prisma migrate diff (detecta migration faltando)
 ├─ auditoria de dependências + secret scanning + CodeQL
 └─ EAS Update de preview (opcional) para revisar o app no PR

merge na main
 ├─ build e push das imagens
 ├─ deploy em staging (migrations automáticas)
 ├─ smoke tests + E2E em staging
 └─ EAS Build preview (APK interno + TestFlight) quando houver mudança nativa

release (tag vX.Y.Z, aprovação manual)
 ├─ backup sob demanda do banco
 ├─ migrations em produção (expand/contract)
 ├─ deploy blue/green ou rolling da API/worker/web
 ├─ smoke tests de produção
 └─ EAS Build production + EAS Submit (Play: faixa interna → produção; iOS: TestFlight → revisão)
```

## 10.5 Distribuição mobile

| Plataforma | Privada / testes | Pública |
|---|---|---|
| Android | APK via EAS (link interno) e **Google Play — teste interno/fechado** | AAB na Google Play (produção) |
| iOS | **TestFlight** (interno até 100 usuários, externo até 10.000 com revisão beta); Ad Hoc para dispositivos registrados | App Store; ou **distribuição privada/unlisted** via Apple Business Manager para uso só por convidados |

- Assinatura: keystore Android e certificados/perfis iOS **gerenciados pelo EAS** (credenciais remotas), com backup do keystore em cofre do cliente.
- Ícone, splash, nome, `bundleIdentifier`/`applicationId` (ex.: `br.com.anotaplantao.creators` — a definir) configurados em `app.config.ts` por ambiente.
- Contas necessárias (em nome da empresa): Apple Developer Program, Google Play Console, Expo (organização).

## 10.6 Backups, retenção e recuperação

| Item | Política |
|---|---|
| PostgreSQL | PITR (7–35 dias) + dump lógico diário cifrado em bucket separado/conta separada, retenção 90 dias |
| Object storage | Versionamento + regra de ciclo de vida; arquivos de conteúdo mantidos pela duração do contrato + prazo definido em D9 |
| Teste de restauração | Mensal em ambiente isolado, documentado |
| Metas | RPO ≤ 15 min, RTO ≤ 4 h (ajustáveis com o cliente) |
| Logs de aplicação | 30 dias quentes; logs de auditoria no banco por ≥ 5 anos (financeiro) |

## 10.7 Monitoramento e alertas

- Saúde: `/health/live`, `/health/ready` (DB, Redis, filas).
- Alertas: taxa de erro 5xx, latência p95, fila de webhooks com atraso, falha de reconciliação, integração sem eventos há X horas, consumo de IA acima de 80% do orçamento, falhas de login anômalas, uso de disco do banco.
- Painel de saúde das integrações dentro do próprio produto (último evento, taxa de falha, fila pendente, botão de reprocessar).
