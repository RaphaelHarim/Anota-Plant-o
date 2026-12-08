# Fase 0 — Auditoria do ambiente e premissas

> Status: **aguardando validação do planejamento**. Nenhuma funcionalidade foi construída nesta fase.

## 1. Estado do repositório

| Item | Situação encontrada |
|---|---|
| Repositório | `RaphaelHarim/Anota-Plant-o`, **vazio** (nenhum commit, nenhum código legado) |
| Branch de trabalho | `claude/gracious-dirac-ro18ub` |
| Código existente a migrar | Nenhum |
| Documentação da API do app Anota Plantão | **Não fornecida** (dependência externa — ver `integrations/anota-plantao-api.md`) |
| Identidade visual existente (logo, cores, fontes) | **Não fornecida** — será criada identidade própria na Fase 2, sujeita à aprovação |

Consequência: é um projeto *greenfield*. Não há dívida técnica herdada, e todas as decisões abaixo são tomadas do zero.

## 2. Ferramentas disponíveis no ambiente de desenvolvimento (container de nuvem)

| Ferramenta | Versão | Uso |
|---|---|---|
| Node.js | 22.x (LTS) | Runtime do backend, web e tooling |
| pnpm | 10.x | Gerenciador de pacotes do monorepo |
| npm | 10.x | — |
| Docker | 29.x | Containers da API, worker, Postgres e Redis |
| PostgreSQL (cliente/servidor) | 16.x | Banco local para testes |
| Redis | 7.0 | Filas BullMQ, rate limiting, cache |
| Java | presente | Necessário para builds Android locais (opcional) |
| Chromium + Playwright | pré-instalados | Testes E2E web |
| Xcode / macOS | **ausente** | Builds iOS serão feitos via **EAS Build (nuvem)** — não exige Mac |
| Android SDK / emulador | ausente | Builds Android via EAS Build; testes Maestro em EAS Workflows ou máquina local |
| Recursos | 4 vCPU, 15 GB RAM, ~60 GB livres | Suficiente para backend, web e testes |

### Implicações

1. **iOS**: compilação, assinatura e envio ao TestFlight serão feitos pelo EAS (Expo Application Services). Exige **conta Apple Developer Program** (paga, anual) em nome da pessoa jurídica.
2. **Android**: APK (teste/distribuição privada) e AAB (Google Play) pelo EAS. Exige **conta Google Play Console** (taxa única).
3. **Testes mobile E2E (Maestro)** precisam de emulador/simulador. Serão executados em pipeline (EAS Workflows ou runner macOS do GitHub Actions) — não neste container.

## 3. Interpretação do domínio (validar)

O Anota Plantão é um aplicativo voltado a profissionais que trabalham em regime de plantão (assinatura paga). O produto a ser construído é a **plataforma que gerencia a operação de marketing de influência** que promove essas assinaturas.

Papéis no primeiro tenant:

| Ator | Quem é | Exemplo |
|---|---|---|
| Administrador | Responsável técnico/dono da operação | Agência/gestão |
| Gestor | Opera campanhas, creators, financeiro | Equipe da gestão |
| Cliente | Equipe do Anota Plantão que aprova e acompanha | Marketing do Anota Plantão |
| Influenciador | Creator contratado | 10 creators/mês |

**Organização (tenant) = uma operação de marketing de uma marca.** O primeiro tenant é "Anota Plantão". Novos clientes no futuro = novos tenants, totalmente isolados.

## 4. Modelo comercial parametrizado (valores iniciais)

Todos estes valores serão **configuração versionada por organização** (tabela `commercial_terms` com vigência), nunca constantes no código. Alterar um valor gera nova versão; o histórico financeiro calculado com a versão antiga é preservado.

| Parâmetro | Valor inicial |
|---|---|
| Duração do projeto | 12 meses |
| Creators por mês | 10 |
| Ações por creator por mês | 1 |
| Ações previstas | 10/mês · 120/ano |
| Meta de assinaturas pagas | 1.000 |
| Gestão | R$ 500/mês (R$ 6.000/ano) |
| Cachê por ação publicada | R$ 100 (R$ 1.000/mês · R$ 12.000/ano) |
| Comissão | 20% da receita líquida elegível recebida |
| Investimento fixo previsto | R$ 18.000/ano (gestão + cachês, sem comissões) |

Todos os valores monetários serão armazenados em **centavos (inteiros)** com moeda `BRL`, nunca em ponto flutuante.

## 5. Definições financeiras (para não confundir receitas)

| Termo | Definição no sistema |
|---|---|
| **Receita bruta** | Valor cobrado do assinante na transação (`gross_amount`) |
| **Receita recebida** | Valor efetivamente liquidado/confirmado pelo provedor de pagamento (`status = PAID/SETTLED`) |
| **Receita líquida** | Receita recebida − taxas do meio de pagamento/loja (quando informadas pela API) − reembolsos − estornos |
| **Receita líquida elegível** | Receita líquida de vendas **atribuídas** a um creator, dentro da janela de atribuição, que passou do **período de carência** (ver decisão pendente D4) |
| **Investimento total** | Gestão + cachês + comissões + despesas adicionais lançadas |
| **Investimento elegível (CAC)** | Configurável; padrão = gestão + cachês + comissões do período |
| **Lucro** | Receita líquida atribuída − investimento total. **Não** é a "receita". |

Fórmulas (implementadas como funções puras em `packages/domain`, com testes unitários):

- Conversão (%) = assinaturas pagas atribuídas ÷ cliques válidos × 100
- CAC = investimento elegível ÷ novos clientes pagantes atribuídos
- ROI (%) = (receita atribuída − investimento total) ÷ investimento total × 100
- Comissão = receita líquida elegível × 20%
- Meta (%) = assinaturas acumuladas ÷ 1.000 × 100

Divisões por zero retornam `null` (exibido como "—"), nunca `0` ou `Infinity`.

## 6. Riscos identificados

| # | Risco | Impacto | Mitigação |
|---|---|---|---|
| R1 | Documentação da API do Anota Plantão indisponível | **Alto** — bloqueia vendas, assinaturas, comissões e ROI reais | Adaptador desacoplado + importação manual auditada (CSV com upload, aprovação e trilha) como contingência; nunca simular vendas |
| R2 | Atribuição de instalação em loja de apps (App Store/Play) não carrega UTM até o app | Alto — cliques não se conectam a assinaturas | Cupom/código do creator como método primário; deep link/referrer como secundário; depende de suporte da API (ver integração) |
| R3 | Rejeição na App Store (app B2B com login) | Médio | Conta demo para revisão, exclusão de conta no app (exigência Apple), política de privacidade, opção de distribuição privada (Apple Business Manager) |
| R4 | Escopo extenso vs. início das campanhas | Alto | Marco operacional antecipado (ver cronograma) |
| R5 | Dados pessoais de creators (CPF, chave PIX) | Alto (LGPD) | Criptografia em nível de campo, acesso restrito, minimização |
| R6 | Custo de IA sem controle | Médio | Registro de consumo, limite mensal por organização, cache |
| R7 | Comissão já paga e venda estornada depois | Médio | Ledger imutável com lançamento de estorno negativo compensado em pagamentos futuros |
| R8 | Vazamento entre tenants | Crítico | 3 camadas: escopo no token, extensão Prisma obrigatória, RLS no PostgreSQL + testes automatizados de isolamento |

## 7. Decisões pendentes que bloqueiam fases específicas

Ver lista completa em [`09-decisoes-pendentes.md`](./09-decisoes-pendentes.md).
