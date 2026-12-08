# 11. Plano de testes

## 11.1 Pirâmide e ferramentas

| Camada | Ferramenta | Escopo | Critério |
|---|---|---|---|
| Unitário — domínio | **Vitest** (`packages/domain`) | Dinheiro, arredondamento, comissão, CAC, ROI, conversão, meta, máquinas de estado, atribuição | **100% das funções financeiras**; casos de borda (zero, negativo, estorno parcial, mudança de termos) |
| Unitário — API | **Jest** (NestJS) | Services, guards, pipes, adaptadores com mocks de HTTP | ≥ 80% de linhas nos módulos de negócio |
| Integração / API | Jest + Supertest + Postgres/Redis reais (Docker/Testcontainers) | Endpoints ponta a ponta, transações, RLS, filas | Todos os endpoints com caso feliz + autorização negada |
| Isolamento multi-tenant | Suíte dedicada | Para **cada** endpoint: usuário da org A tenta ler, alterar, listar e referenciar dados da org B | Zero vazamentos; bloqueia merge |
| Matriz de permissões | Testes gerados da matriz (tabela → casos) | Cada papel × cada permissão | Espelha `03-autenticacao-e-permissoes.md` |
| Contrato | OpenAPI diff no CI | Detecta quebra de contrato não intencional | Quebra exige `/v2` ou aprovação |
| E2E web | **Playwright** | Login por perfil, fluxo completo campanha → briefing → upload → aprovação → publicação → cachê, relatórios, notificações | Fluxos críticos verdes em staging |
| E2E mobile | **Maestro** (Android emulador + iOS simulador) | Login, navegação por perfil, upload por câmera/galeria, aprovação, push (deep link) | Fluxos críticos verdes antes de cada release |
| Componentes | Testing Library (web e RN) | Formulários, estados vazios/erro/carregando | Componentes do design system |
| Segurança | OWASP ZAP (baseline) em staging, `pnpm audit`, CodeQL, Trivy, secret scanning, testes de força bruta/rate limit, testes de reuso de refresh token, upload malicioso (tipo falso, tamanho) | OWASP ASVS nível 2 como referência | Sem achados altos/críticos abertos |
| Integração Anota Plantão | Testes de contrato do adaptador com **fixtures reais anonimizadas** fornecidas na documentação; sandbox do provedor se existir | Assinatura de webhook, idempotência (evento duplicado), fora de ordem, reembolso após comissão, reconciliação | Só após receber a documentação |
| Financeiro (cenários) | Testes de cenário com ano simulado em memória (dados fictícios, apenas em teste) | 12 meses × 10 creators: cachês, gestão, comissões, estornos, pagamentos parciais | Totais batem com planilha de referência aprovada pelo cliente |
| Carga | k6 | Redirecionador de links (picos após publicação), webhooks em rajada | p95 < 100 ms no redirecionador; sem perda de webhook |
| Acessibilidade | axe (Playwright) + revisão manual | Telas principais | WCAG 2.2 AA |

## 11.2 Cenários financeiros obrigatórios (exemplos)

1. Venda de R$ 29,90 atribuída por cupom → comissão `ON_HOLD` de R$ 5,98 → após carência vira `AVAILABLE`.
2. Reembolso total antes da carência → reversão; comissão disponível = 0.
3. Reembolso após comissão paga → reversão negativa abate do próximo pagamento; saldo negativo é exibido e não some.
4. Estorno (chargeback) parcial → reversão proporcional.
5. Mesmo webhook recebido 3 vezes → uma única venda e uma única comissão.
6. Webhook de reembolso chega antes do de pagamento → processamento correto após reordenação.
7. Alteração de 20% → 25% a partir de março → vendas de fevereiro continuam com 20%.
8. Ação cancelada antes da publicação → nenhum cachê; ação verificada → exatamente um cachê.
9. Venda `is_test` → nunca aparece em métricas de produção.
10. CAC com zero clientes → `null`, não divisão por zero.

## 11.3 Gates de qualidade por fase

Nenhuma fase avança com: testes falhando, achado de segurança alto/crítico aberto, falha na suíte de isolamento, ou migration sem revisão. Cada entrega de fase traz o relatório de testes executados.
