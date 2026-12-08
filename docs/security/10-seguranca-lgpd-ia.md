# Segurança, LGPD e governança da IA

## Controles de segurança

| Controle | Implementação |
|---|---|
| Transporte | HTTPS/TLS 1.2+ em tudo; HSTS; Redis e Postgres com TLS em produção |
| Autenticação | Ver `03-autenticacao-e-permissoes.md` (argon2id, JWT curto, refresh rotativo com detecção de reuso, MFA admin) |
| Autorização | RBAC + escopo por registro no backend; deny-by-default (rota sem `@RequirePermission` não compila no lint customizado) |
| Isolamento | Token + extensão Prisma + RLS + FKs compostas + suíte de testes |
| Rate limiting | Redis (borda + aplicação): login, recuperação de senha, IA, webhooks, redirecionador |
| Validação | Zod em toda entrada; limites de tamanho; listas fechadas de ordenação/filtro |
| SQL injection | Prisma parametrizado; `$queryRaw` apenas com template tag (lint proíbe `$queryRawUnsafe`) |
| XSS | React escapa por padrão; briefings em JSON estruturado; sanitização (DOMPurify) se houver rich text; CSP com nonce |
| Arquivos | Bucket privado; upload por URL pré-assinada com tipo/tamanho fixados; verificação de *magic bytes* e checksum; varredura antivírus (ClamAV no worker) antes de `READY`; download por URL assinada de curta duração após checagem de permissão |
| Segredos | Cofre de segredos por ambiente; credenciais de integrações cifradas (AES-256-GCM, envelope com chave mestra no KMS) |
| Dados sensíveis | CPF, telefone, chave PIX, razão social cifrados por campo; `document_hash` para unicidade; mascaramento em respostas e logs |
| Auditoria | `audit_logs` append-only para autenticação, permissões, aprovações, financeiro, integrações, exportações |
| Dependências | Renovate + `pnpm audit` + CodeQL + Trivy no CI |
| Headers | `helmet` na API; CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` na web |

## LGPD

| Princípio | Aplicação |
|---|---|
| Base legal | Creators e usuários: execução de contrato e legítimo interesse (prospecção no CRM com dados públicos), consentimento onde aplicável (ex.: notificações de marketing) |
| Minimização | Assinantes do Anota Plantão: apenas IDs pseudonimizados, valores, datas, plano, cupom. **Nenhum dado de paciente é coletado, armazenado ou processado** |
| Transparência | Termos e política de privacidade versionados; aceite registrado em `consents` |
| Direitos do titular | Exportação dos próprios dados (JSON/CSV) e exclusão/anonimização de conta pelo app e web; registros financeiros mantidos pelo prazo legal, desvinculados quando possível |
| Retenção | Jobs automáticos de expurgo conforme D9 |
| Segurança | Controles acima; registro de incidentes e plano de resposta |
| Operadores | Lista de suboperadores (nuvem, e-mail, IA, Sentry) documentada; IA configurada para não reter dados para treinamento quando o provedor oferecer essa opção |
| Dados de demonstração | Exclusivamente fictícios; seed de produção não cria dados de exemplo |

## Anota Intelligence — arquitetura e salvaguardas

- **Porta `AIProvider`** (`generate`, `generateStructured`, `estimateCost`) com adaptadores por fornecedor; modelo, credencial e orçamento configuráveis por organização em `ai_settings`.
- **Contexto mínimo e autorizado**: o *context builder* busca apenas dados que o usuário solicitante pode ver (mesmos guards), agregados quando possível; dados pessoais sensíveis (CPF, PIX) nunca entram em prompts.
- **Saídas estruturadas** validadas por Zod (ex.: briefing com objetivo, mensagens-chave, ganchos, CTA, roteiro, Stories).
- **Humano no controle**: toda saída é rascunho (`ai_requests.output`). Aplicar em um briefing exige `POST /ai/requests/:id/accept`; a IA não tem permissão de aprovar, publicar, transferir ou alterar valores — essas rotas não aceitam chamadas originadas da IA.
- **Custos**: tokens, custo estimado e latência gravados por requisição; bloqueio ao atingir 100% do orçamento mensal; alerta em 80%.
- **Análises sem dados suficientes** retornam explicitamente "dados insuficientes" em vez de conclusões inventadas; números citados pela IA vêm de consultas do backend, não do modelo.
- Processamento em fila (worker) para relatórios e análises longas; streaming para geração interativa de textos curtos.
