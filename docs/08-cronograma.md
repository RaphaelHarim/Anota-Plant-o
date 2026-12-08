# 12. Cronograma de desenvolvimento

Estimativa em semanas de trabalho contínuo, assumindo validações do cliente em até 2 dias úteis por marco. As fases seguem a ordem obrigatória, com sobreposição onde não há dependência.

| Fase | Entregas | Duração | Semanas | Dependências externas |
|---|---|---|---|---|
| **0 — Auditoria** | Esta documentação | concluída | 0 | Validação do planejamento |
| **1 — Fundação** | Monorepo, Docker Compose, NestJS, Prisma + migrations iniciais, RLS, autenticação completa, convites, recuperação de senha, sessões, RBAC, auditoria, CI | 3 sem | 1–3 | Provedor de e-mail (pode usar Mailpit em dev) |
| **2 — Design system** | Tokens, tema web/mobile, componentes base, layouts e navegação por perfil, proposta visual aprovada | 2 sem | 3–5 (paralelo ao fim da F1) | Aprovação da identidade visual |
| **3 — Web** | Cascas completas dos 3 ambientes, telas conectadas à API da F1 (usuários, organização, perfil) | 2 sem | 5–7 | — |
| **4 — Mobile** | App Expo com autenticação, navegação por perfil, upload (câmera/galeria/multipart), push, builds de preview Android/iOS | 3 sem | 6–9 | Contas Apple/Google/Expo |
| **5 — Comerciais** | CRM, campanhas (plano anual), ações, briefings, conteúdo/versões, aprovações, calendário — web e mobile | 4 sem | 8–12 | — |
| ⭐ **Marco operacional** | Operação de campanhas pode começar com dados reais (sem vendas automáticas) | — | **12** | — |
| **6 — Rastreamento** | Redirecionador, UTM, cupons, cliques válidos, eventos, atribuição | 2 sem | 12–14 | Política de cupons do Anota Plantão |
| **7 — Integração** | Adaptador Anota Plantão, webhooks, reconciliação, painel de saúde, importação CSV auditada | 2–3 sem | 14–17 | **Documentação da API (bloqueante para o adaptador)** |
| **8 — Financeiro** | Termos versionados, cachês, gestão, comissões (ledger), pagamentos, despesas, CAC/ROI/meta, relatórios PDF/XLSX/CSV | 3 sem | 15–18 | Regras D1–D6 confirmadas |
| **9 — IA** | Camada de provedores, geração de briefing/roteiro/ganchos/CTA/Stories, análises, comparação, recomendações, relatório executivo, consumo e custos | 2 sem | 18–20 | Chave e orçamento de IA |
| **10 — Testes** | Endurecimento: E2E completos, Maestro, ZAP, carga, acessibilidade, MFA admin, revisão LGPD | 2 sem | 20–22 | — |
| **11 — Produção** | Infra de produção, domínio, deploy, homologação com o cliente, envio às lojas, monitoramento | 2 sem (+ tempo de revisão das lojas) | 22–24 | Domínio, contas, aprovação Apple/Google |

**Total estimado: ~24 semanas** até produção completa, com **operação de campanhas viável na semana 12**.

## Recomendação de priorização

Como o projeto comercial tem 12 meses e começa a contar quando as campanhas começam, recomendo:

1. Seguir a ordem obrigatória, mas liberar em produção o **Marco operacional** (F1–F5) para que os primeiros meses de campanha já rodem dentro da plataforma (creators, briefings, uploads, aprovações).
2. Enquanto a API do Anota Plantão não estiver disponível, cachês e gestão já são calculáveis (não dependem de vendas); comissões ficam pendentes de dados reais e são calculadas retroativamente quando a integração ou a importação auditada entrar — sem números fictícios no painel.

## Formato de entrega de cada fase

Ao fim de cada fase será apresentado: o que foi desenvolvido · arquivos criados/alterados · testes executados · resultados · pendências · próxima etapa.
