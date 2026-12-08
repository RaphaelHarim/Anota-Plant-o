# 8–9. Estratégia mobile e estratégia web

## 8. Mobile (Android e iOS)

### Stack
Expo (SDK estável mais recente no início da Fase 4, com **New Architecture**), React Native, TypeScript, Expo Router, NativeWind, TanStack Query, Zustand (apenas estado de UI/sessão), Expo SecureStore, Expo Notifications, Expo Image Picker, Expo Camera, Expo File System, `expo-image`, `react-native-reanimated`/`gesture-handler`.

**Aplicativo nativo compilado** (não WebView). Builds de desenvolvimento com `expo-dev-client`.

### Navegação por perfil

Após login, `GET /me` define o grupo de rotas. Um usuário só monta o grupo do seu papel.

| Perfil | Abas inferiores |
|---|---|
| Influenciador | Início · Campanhas · Entregas · Ganhos · Perfil |
| Cliente | Visão geral · Aprovações (badge) · Campanhas · Relatórios · Conta |
| Admin/Gestor | Painel · Operação (campanhas/ações/calendário) · Creators (CRM) · Financeiro · Mais (IA, integrações, usuários, configurações) |

Telas densas do admin (tabelas grandes) viram listas com cards compactos, filtros em *bottom sheet* e detalhes empilhados — mesma capacidade, outra apresentação.

### Envio de conteúdo pelo celular (fluxo crítico do creator)

1. Câmera ou galeria (Image Picker/Camera) → validação local (tipo, duração, tamanho).
2. `POST /files/uploads` → URL pré-assinada; vídeos grandes em **multipart** com retomada.
3. Upload com barra de progresso, continua em segundo plano quando o SO permite; falha de rede → retentativa automática.
4. `POST /files/:id/complete` → `content-versions` criada → cliente notificado.
5. Histórico de versões com comentários de ajuste lado a lado.

### Sessão e segurança
- Refresh token no SecureStore; access em memória; renovação silenciosa com fila de requisições durante o refresh.
- Bloqueio opcional por biometria (`expo-local-authentication`) para abrir o app.
- Nenhum dado sensível em AsyncStorage; cache do TanStack Query persistido apenas para dados não sensíveis.
- Certificado/HTTPS obrigatório; sem tráfego claro (ATS no iOS, `usesCleartextTraffic=false` no Android).

### Notificações push
Expo Notifications + Expo Push Service (FCM no Android, APNs no iOS). Token registrado em `/devices`; removido no logout. Deep links (`anotaplantao://actions/:id`) abrem a tela correta.

### Offline
Leitura do último estado em cache (listas, briefings); ações de escrita exigem conexão, com mensagem clara. Uploads enfileirados localmente até reconectar.

### Atualizações
- **EAS Update** (OTA) para correções JS em canais `preview` e `production`, respeitando `runtimeVersion`.
- Mudanças nativas → novo build nas lojas.
- API pode exigir versão mínima (`426`) para contratos quebrados.

### Requisitos de loja já previstos
- Exclusão de conta dentro do app (Apple 5.1.1(v)) → `DELETE /me`.
- Conta de demonstração para revisão (dados fictícios).
- Política de privacidade e formulário *Data safety* (Google) / *Privacy Nutrition Labels* (Apple).
- Textos de permissão de câmera/galeria/notificações em português.

## 9. Web

### Stack
Next.js (App Router), React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query (+ TanStack Table para tabelas avançadas), React Hook Form + Zod, Recharts, `date-fns` (pt-BR).

### Arquitetura
- Grupos de rotas por perfil: `(admin)`, `(client)`, `(creator)`, `(auth)`. `middleware.ts` faz a primeira barreira de navegação; **a autorização real é sempre da API**.
- Dados via `packages/api-client` (mesmos hooks do mobile). Server Components para casca e layout; dados de negócio buscados no cliente com TanStack Query (cache, invalidação após mutações, atualização otimista em aprovações).
- Paridade funcional total com o mobile; a web acrescenta conveniências de desktop.

### Padrões de UX
- Sidebar recolhível + barra superior com busca global e **paleta de comandos (⌘K / Ctrl+K)**.
- Atalhos: `g c` campanhas, `g a` aprovações, `n` novo, `?` lista de atalhos.
- Tabelas: ordenação, filtros salvos, seleção em massa, colunas configuráveis, exportação CSV.
- Calendário mensal/semanal de prazos e publicações.
- Dashboards com Recharts, estados vazios explicativos ("Integração de vendas ainda não conectada") em vez de zeros enganosos.
- Painel lateral (*sheet*) para detalhes sem perder o contexto da lista; modais apenas para confirmações e formulários curtos.
- Upload por arrastar-e-soltar com progresso e retomada.
- Responsivo: funciona em tablet e celular, embora o app nativo seja a experiência mobile recomendada.

### Segurança web
CSP restritiva com nonce, `X-Frame-Options: DENY`, HSTS, `Referrer-Policy: strict-origin-when-cross-origin`, cookies `HttpOnly/Secure/SameSite=Strict`, sanitização de qualquer HTML de briefing (o editor gera estrutura JSON, não HTML livre).

### Acessibilidade
WCAG 2.2 AA: contraste dos tokens validado, navegação por teclado, foco visível, `aria` nos componentes (shadcn/Radix), alvos de toque ≥ 44 px no mobile, suporte a fonte dinâmica.

## Design system (Fase 2) — direção proposta

- **Tokens únicos** em `packages/design-tokens` → tema Tailwind (web) e NativeWind (mobile).
- Identidade própria, sóbria e de alta legibilidade: neutros frios para superfícies, **uma cor de marca** para ações primárias, cores semânticas (sucesso/alerta/erro/informação) com contraste AA, modo claro e escuro.
- Tipografia: uma família sans-serif com bons números tabulares (essencial para tabelas financeiras).
- Componentes base equivalentes nas duas plataformas: Button, Input, Select, Card, Badge de status, Avatar, Tabs, Sheet/BottomSheet, Toast, EmptyState, Skeleton, StatCard, StatusTimeline, FileUploader, ApprovalPanel.
- Proposta visual (paleta, tipografia e telas-chave) será apresentada para aprovação antes da implementação das telas.
