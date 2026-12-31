# Flow 2.0 · Compras e fila EAI

O [diagrama BPMN 2.0](../totvs/flow/compras.bpmn) pode ser aberto em um modelador compatível com BPMN DI. Quatro raias separam solicitação, gestão, financeiro e integração. O processo é descritivo e as condições usam os nomes de campos do [domínio da Suite](../server/exchange.ts).

## Reproduzir no portal

Em **Flow e EAI**, solicite uma compra de R$ 7.200,00 para Oficina Industrial Sul, empresa 01, filial 01 e centro PCP. A primeira solicitação de uma base vazia recebe SC-0001.

1. Aprove pela gestão. A versão passa de 1 para 2 e o financeiro recebe a decisão. Cada etapa pendente tem prazo de 24 horas. O vencimento marca o atraso e mantém a decisão em aberto.
2. Aprove pelo financeiro. O pedido muda para a versão 3 e a mensagem entra na fila EAI na mesma transação. Na instalação autenticada, gestão (manager) e financeiro (finance) usam contas distintas, diferentes da autoria. Uma conta de administração também pode exercer uma alçada, mantendo a separação por pessoa. A demonstração aberta permite percorrer os papéis com a mesma conta.
3. Em **Mensagens EAI**, simule indisponibilidade. A mensagem permanece na fila e o destino não recebe um lançamento nessa tentativa.
4. Escolha **Perder confirmação**. O destino gera o recibo e a fila fica sem a confirmação. Anote o recibo.
5. Use **Recuperar envio**. O recibo deve ser o mesmo. Confira as três tentativas no histórico e exporte o JSON. O total esperado no destino é um lançamento.

No seletor **Exibir na fila**, use **Sem entrega confirmada** para incluir as mensagens novas e as que precisam de recuperação. **Para recuperar** mostra apenas destinos indisponíveis ou envios sem confirmação. Depois da recuperação, volte para **Todas as mensagens** e confira o recibo. A coluna de recibos de vendas continua disponível para criar mensagens.

Na leitura `/exchange/board`, `queue=all` é o padrão. Os filtros `queue=pending` e `queue=recovery` atuam antes da paginação e não ampliam o acesso dos perfis.

Faça também uma compra de R$ 5.000,00. A decisão favorável da gestão já a libera. Um centavo acima desse valor exige aprovação financeira. Uma recusa na gestão ou no financeiro encerra a solicitação, exige motivo com 4 a 160 caracteres e não cria mensagem de saída.

## Contrato de simulação para Fluig

O [exemplo sintético](../totvs/flow/fluig.example.json) descreve o formato interno edy.fluig.purchase.v1. O [adaptador](../totvs/flow/bridge.ts) converte uma solicitação em campos de formulário e confere as decisões recebidas. A transformação é exercitada nos testes locais. A interface do portal chama o domínio diretamente.

| Dado            | Regra                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| process         | EdyPurchase, identificador do modelo BPMN local                                                       |
| correlation     | Empresa, filial e referência SC separadas por dois-pontos                                             |
| formFields      | Solicitação, empresa, filial, centro de custo, fornecedor e valor em centavos convertidos em texto    |
| decisions       | Etapa, versão observada e decisão. Inclua reason apenas ao recusar                                    |
| expectedMessage | Mensagem EAI mínima a conferir na saída. A versão do contrato é independente da versão da solicitação |

A identidade vem da sessão. O adaptador rejeita perfis e identificadores de usuário enviados nos campos de decisão. A validação da alçada, dos responsáveis e da versão ocorre novamente no serviço. A chave, empresa e filial identificam a mensagem dentro da base da empresa. Dados de fornecedor e aprovação ficam fora do pacote EAI.

Este formato é uma proposta de mapeamento independente. Para uma integração real, confirme processo publicado, identificadores de atividades, campos, usuários, grupos, autenticação e versões na [documentação da API Fluig](https://api.fluig.com/latest/index.html) da instalação autorizada. O ensaio local não transmite dados nem comprova execução no Fluig.

## Evidências

```sh
node --test tests/flow-bpmn.test.ts
```

Os [testes](../tests/flow-bpmn.test.ts) conferem XML, referências entre nós, alcance, raias, condições e geometria, comparam o exemplo ao recibo da fila e exercitam aprovação, rejeição, perda de confirmação e retomada em SQLite isolado. O modelo contém 16 nós e 18 fluxos. A leitura adicional com bpmn-moddle 10.4.0 em ambiente temporário terminou sem avisos.
