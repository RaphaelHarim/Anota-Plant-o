# Decisões de negócio (D1–D16)

> **Status (08/12/2026): propostas padrão aprovadas pelo cliente.** Os valores de D1–D7 estão implementados como termos comerciais versionados (`commercial_terms`) e podem ser alterados por um Administrador criando uma nova versão — o histórico nunca é reescrito. D13 e D16 continuam dependendo de informações externas.

| # | Pergunta | Decisão (proposta padrão aprovada) | Impacta |
|---|---|---|---|
| D1 | A comissão de 20% incide só na **primeira cobrança** do assinante ou também nas **renovações**? Por quanto tempo? | Primeira cobrança + renovações dentro de 12 meses da assinatura atribuída (configurável) | Fase 8 |
| D2 | "Receita líquida elegível" desconta taxas da loja/gateway e impostos? | Desconta taxas de meio de pagamento/loja informadas pela API e reembolsos/estornos; não desconta impostos (configurável) | Fase 8 |
| D3 | Regra de atribuição quando há cupom e link de creators diferentes | Cupom vence; senão último clique válido dentro de 30 dias | Fase 6 |
| D4 | Período de carência antes da comissão ficar disponível | 30 dias após o pagamento (cobre direito de arrependimento de 7 dias e maioria dos estornos) | Fase 8 |
| D5 | Quem confirma a publicação para liberar o cachê de R$ 100? Há prazo de permanência do post? | Gestor verifica o link; cachê liberado na verificação; ação removida antes de X dias pode ser cancelada | Fase 5/8 |
| D6 | Periodicidade e forma de pagamento aos creators; exigência de nota fiscal (MEI/PJ)? | Mensal, via PIX feito fora da plataforma, com comprovante anexado; NF opcional configurável | Fase 8 |
| D7 | A meta de 1.000 assinaturas conta assinaturas **novas pagas acumuladas** ou **ativas** no momento? | Novas assinaturas pagas atribuídas, acumuladas, líquidas de reembolsos | Fase 8 |
| D8 | O tenant é a **marca** (Anota Plantão) ou a **agência** que no futuro atenderá várias marcas? | Tenant = marca/operação; uma agência poderá ter membership em vários tenants | Fase 1 |
| D9 | Prazos de retenção (conteúdos, dados de creators inativos, logs) | Financeiro/auditoria: 5 anos; conteúdos: duração do contrato + 1 ano; creators prospectados sem contrato: 12 meses | Fase 10 |
| D10 | Provedor de nuvem e orçamento mensal de infraestrutura | AWS sa-east-1 com serviços gerenciados (ou Render/Vercel para custo menor no início) | Fase 11 |
| D11 | Provedor e orçamento de IA | Camada agnóstica; provedor padrão Anthropic (Claude) com orçamento mensal configurável | Fase 9 |
| D12 | Administrador pode aprovar conteúdo em nome do cliente? | Não por padrão; habilitável por configuração, sempre auditado | Fase 5 |
| D13 | Nome do app nas lojas, domínio, bundle ID, conta Apple/Google em nome de qual CNPJ | A definir pelo cliente | Fase 4/11 |
| D14 | Os 10 creators são os mesmos o ano todo ou rotativos? | Suportar ambos (contratação por campanha mensal) | Fase 5 |
| D15 | Distribuição do app: pública nas lojas ou privada (somente convidados)? | Pública com acesso apenas por convite (login obrigatório); TestFlight/teste interno na homologação | Fase 11 |
| D16 | Documentação da API do Anota Plantão | Ver `integrations/anota-plantao-api.md` | **Fase 7** |
