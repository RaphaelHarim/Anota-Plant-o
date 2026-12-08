# Integração com a API do aplicativo Anota Plantão

## Status: ⛔ DEPENDÊNCIA EXTERNA — documentação não fornecida

Nenhum endpoint, formato de payload ou credencial foi inventado. A integração será construída como **adaptador desacoplado** (`SalesProvider`, ver `architecture/04-contratos-api.md` §7.4). Até a documentação chegar:

- O domínio (vendas, assinaturas, reembolsos, comissões) é implementado e testado sobre o formato **normalizado interno**.
- O painel mostra "Integração de vendas não conectada" — nunca números simulados.
- Contingência: **importação CSV auditada** (upload → validação → pré-visualização → aprovação por Administrador → registro com `source = MANUAL_IMPORT`), somente com exportações reais do Anota Plantão.

## O que precisamos receber do time do Anota Plantão

### Acesso
1. Documentação da API (OpenAPI/Postman) e URL de sandbox/homologação.
2. Método de autenticação (API key, OAuth2 client credentials, mTLS) e processo para emitir credenciais por ambiente.
3. Limites de requisição.

### Webhooks
4. Lista de eventos: pagamento aprovado, renovação, falha de cobrança, cancelamento, reembolso, chargeback, alteração de plano.
5. Como os webhooks são assinados (HMAC? cabeçalho? algoritmo?) e política de reenvio.
6. Identificador único do evento (para idempotência) e garantia (ou não) de ordem.
7. Possibilidade de cadastrar a URL por ambiente.

### Dados de venda
8. Identificador da transação e da assinatura; planos e preços.
9. Valores disponíveis: bruto, taxas (gateway/loja), líquido, data de liquidação.
10. Como compras feitas via **App Store / Google Play (in-app)** aparecem (taxa de 15–30% da loja impacta a "receita líquida").
11. Endpoint de listagem por período (para reconciliação diária).

### Atribuição (ponto mais crítico)
12. O app suporta **cupom/código de indicação** por creator? Podemos criar cupons via API?
13. A transação retorna o cupom utilizado?
14. Há suporte a parâmetros de origem (UTM, `click_id`, *install referrer* do Android, links diferidos) no cadastro/assinatura?
15. Existe identificador de "cliente novo" vs. "cliente que já assinou antes"?

### Privacidade
16. Confirmação de que **nenhum dado de paciente** trafega nessa API. Precisamos apenas de identificadores pseudonimizados do assinante, valores, datas, plano e cupom.

## Comportamento técnico já definido

| Requisito | Implementação |
|---|---|
| Autenticação | Credenciais cifradas em `integrations.credentials_enc`, por ambiente |
| Webhooks | Endpoint público `/v1/webhooks/anota-plantao`; valida assinatura sobre o corpo bruto; responde 202 rápido; processa em fila |
| Idempotência | `UNIQUE (integration_id, external_event_id)` + `UNIQUE (organization_id, external_id)` em vendas |
| Retentativas | BullMQ com backoff exponencial (até 8 tentativas), depois *dead letter* visível no painel com botão "reprocessar" |
| Fora de ordem | Eventos aplicados por estado + `occurred_at`; reembolso sem venda fica pendente até a venda chegar ou a reconciliação buscá-la |
| Reconciliação | Job diário compara período com a listagem da API; diferenças geram registros com `source = RECONCILIATION` e alerta |
| Logs | Payload bruto guardado (com campos pessoais mascarados), status e erro por evento |
| Saúde | Último evento recebido, taxa de erro 24 h, fila pendente, último sucesso de reconciliação, teste de credenciais |
| Ambientes | Credenciais e URLs de sandbox em staging; `is_test` bloqueado em produção |
