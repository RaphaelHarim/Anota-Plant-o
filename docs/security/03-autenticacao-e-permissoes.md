# 5–6. Fluxos de autenticação e matriz de permissões

## 5.1 Modelo de tokens

| Elemento | Decisão |
|---|---|
| Senha | argon2id (parâmetros OWASP), mínimo 10 caracteres, checagem contra senhas vazadas comuns |
| Access token | JWT assinado (EdDSA/Ed25519), **15 min**, claims: `sub` (user), `org` (organização ativa), `mid` (membership), `sid` (sessão), `role`, `ver` (versão de permissões) |
| Refresh token | Opaco, 256 bits aleatórios, armazenado **apenas o hash** em `sessions`; validade 30 dias (deslizante), máximo absoluto 90 dias |
| Rotação | Cada uso do refresh emite um novo e invalida o anterior. **Reuso de um refresh já rotacionado revoga toda a família** (indício de roubo) |
| Web | Refresh em cookie `HttpOnly; Secure; SameSite=Strict; Path=/v1/auth`; access token apenas em memória. Mutação exige header `X-Requested-With` + checagem de `Origin` (CSRF) |
| Mobile | Refresh no **Expo SecureStore** (Keychain/Keystore); access em memória; header `Authorization: Bearer` |
| Revogação | Logout (sessão atual), "sair de todos os dispositivos", revogação pelo admin, troca de senha revoga todas as outras sessões |
| Permissões alteradas | `ver` incrementa na membership; tokens com versão antiga são recusados → força refresh com papel atualizado |
| MFA | TOTP obrigatório para Administrador (opcional para demais) — Fase 1 prepara, ativação na Fase 10 |
| Rate limit | Login: 5 tentativas/15 min por e-mail+IP, bloqueio progressivo; respostas genéricas (não revelam se e-mail existe) |

## 5.2 Login

```mermaid
sequenceDiagram
  autonumber
  participant App as Web/Mobile
  participant API
  participant DB as PostgreSQL
  App->>API: POST /v1/auth/login {email, password}
  API->>API: rate limit (Redis)
  API->>DB: busca usuário + memberships ativas
  API->>API: verifica argon2id
  alt 1 organização
    API->>DB: cria sessão (hash do refresh, family_id)
    API-->>App: access + refresh (cookie ou corpo p/ mobile) + perfil
  else várias organizações
    API-->>App: lista de organizações + token de seleção (2 min)
    App->>API: POST /v1/auth/select-organization
    API-->>App: access + refresh
  end
  App->>App: roteia para área do papel (admin/cliente/creator)
```

## 5.3 Refresh com rotação e detecção de reuso

```mermaid
sequenceDiagram
  autonumber
  participant App
  participant API
  participant DB
  App->>API: POST /v1/auth/refresh (refresh R1)
  API->>DB: localiza sessão por hash(R1)
  alt R1 válido e não usado
    API->>DB: marca R1 rotacionado, cria R2 (mesma família)
    API-->>App: novo access + R2
  else R1 já rotacionado (reuso)
    API->>DB: revoga toda a família
    API->>API: registra AuditLog + alerta de segurança
    API-->>App: 401 → login obrigatório
  else expirado/revogado
    API-->>App: 401
  end
```

## 5.4 Convite e cadastro

1. Admin/Gestor cria convite (`POST /v1/invitations`) com e-mail e papel. Para influenciador, o convite é vinculado ao registro do CRM (`influencer_id`).
2. E-mail com link `https://app.dominio/convite/{token}` (token de 32 bytes, hash no banco, expira em 7 dias, uso único).
3. Usuário define nome e senha e aceita termos/consentimento LGPD → cria `user` (se novo) + `membership` + `consents`.
4. Se o e-mail já tem conta, o convite apenas adiciona a membership após login.
5. Não existe cadastro público aberto.

## 5.5 Recuperação de senha

1. `POST /v1/auth/password/forgot {email}` → resposta sempre 202 (não revela existência).
2. E-mail com token de uso único (30 min).
3. `POST /v1/auth/password/reset {token, newPassword}` → atualiza hash, **revoga todas as sessões**, notifica o usuário por e-mail.

## 5.6 Autorização no backend

Toda rota passa por: `JwtAuthGuard` → `TenantGuard` (abre transação com `SET LOCAL app.org_id`) → `PermissionsGuard` (`@RequirePermission('campaign.update')`) → **checagem de escopo no service** (ex.: influenciador só acessa ações onde `influencer.user_id = sub`). O papel informado pelo frontend nunca é considerado; o frontend só usa o perfil retornado por `GET /v1/me` para decidir o que **exibir**.

---

## 6. Matriz de permissões

Legenda: **C** criar · **R** ler · **U** editar · **D** excluir/arquivar · **A** aprovar/decidir · **(próprio)** apenas registros vinculados ao próprio usuário/influenciador · **—** sem acesso.

| Módulo / recurso | Administrador | Gestor | Cliente | Influenciador |
|---|---|---|---|---|
| Organização e configurações | CRUD | R | R (dados básicos) | — |
| Termos comerciais (valores, %) | CRUD (nova versão) | R | R | R (próprio contrato) |
| Usuários e convites | CRUD | C/R/U (exceto Administradores) | R (usuários do cliente) | — |
| Sessões | R/D (todas) | R/D (próprias) | R/D (próprias) | R/D (próprias) |
| CRM de influenciadores | CRUD | CRUD | R (perfil público e métricas) | R/U (próprio perfil, dados de pagamento) |
| Dados sensíveis (CPF, PIX) | R | R (mascarado; completo com permissão `influencer.sensitive.read`) | — | R/U (próprio) |
| Campanhas | CRUD | CRUD | R | R (contratadas e abertas a ele) |
| Seleção de creators da campanha | CRUD | CRUD | **A** | R (próprio status) |
| Ações e prazos | CRUD | CRUD | R | R/U (próprio: status de produção, link publicado) |
| Briefings | CRUD | CRUD | R / **A** | R (próprio, somente aprovado) |
| Conteúdo (upload/versões) | CRUD | CRUD | R | C/R (próprio) |
| Aprovação de conteúdo | **A** (pode aprovar em nome do cliente, se a configuração permitir; fica registrado) | — | **A** | — |
| Verificação de publicação | U | U | R | — |
| Links e cupons | CRUD | CRUD | R | R (próprio) |
| Eventos de rastreamento / cliques | R | R | R (agregado) | R (próprio, agregado) |
| Vendas e assinaturas | R + importação | R + importação (aprovação por Admin) | R (agregado) | R (atribuídas a ele, sem dados do assinante) |
| Comissões | R / U (ajuste com justificativa) | R | R | R (próprio) |
| Cachês | R / U | R / U | R | R (próprio) |
| Despesas e gestão | CRUD | CRUD | R | — |
| Pagamentos a creators | C/R / **A** / baixa | C/R (rascunho) | R | R (próprio extrato) |
| Métricas (CAC, ROI, meta) | R | R | R | — (vê apenas as próprias métricas) |
| Relatórios | C/R | C/R | C/R | C/R (próprio extrato) |
| Anota Intelligence | Todas as funções + configuração | Todas as funções | Análises e relatório executivo | Roteiros, ganchos, CTAs, Stories (sobre o próprio briefing) |
| Configuração de IA (modelo, chave, orçamento) | CRUD | R (consumo) | — | — |
| Integrações e saúde | CRUD | R | — | — |
| Logs de auditoria | R | R (operacionais) | — | — |
| Notificações | próprias + preferências | idem | idem | idem |
| Privacidade (exportar/excluir conta) | atende solicitações | — | própria | própria |

Regras adicionais:

- **Segregação de funções** (configurável): quem cria o rascunho de pagamento não pode ser o único aprovador.
- Gestor não promove ninguém a Administrador nem altera termos comerciais.
- Cliente nunca vê dados bancários/documentos de creators.
- Influenciador nunca vê dados de outro influenciador (nem rankings com nomes, a menos que habilitado).
- Toda decisão (aprovação, pagamento, ajuste, alteração de termo, mudança de papel) gera `audit_logs`.
