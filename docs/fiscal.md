# EDY Fiscal

A equipe compara os produtos e valores do XML com o pedido comercial e registra a decisão. O módulo não altera pedidos, estoque ou expedição. A conferência interna não verifica assinatura, validade tributária, protocolo ou autorização da SEFAZ.

## Roteiro de demonstração

1. Em **Conferência fiscal**, selecione **Importar XML** e **Usar exemplo**. O arquivo parcial fictício [exemplo-nfe.xml](../public/exemplo-nfe.xml) corresponde ao pedido PV-00001, com quatro unidades de COL-100 a R$ 375,00 cada.
2. Escolha **Analisar XML**. Confira os itens e o total de R$ 1.500,00. A prévia não cria uma nota.
3. Selecione **Registrar nota** e **Marcar como conferida**. Abra a nota 4123 para consultar as duas decisões. A chave só pode ser importada uma vez.
4. Para simular uma exceção, abra a nota 4102 da base de demonstração. Compare a quantidade com o pedido, preencha **Justificativa** e clique em **Encaminhar para revisão**. O filtro **Em revisão** mostra a fila interna. Não há envio externo.

Use apenas dados fictícios na demonstração. Em um XML próprio, informe o pedido como número ou no formato PV-00001. Sem vínculo, a conferência exige justificativa e se limita à consistência dos itens e totais.

## Critérios e limites

- XML UTF-8 até 256 KiB. O leitor aceita NFe ou nfeProc com uma NFe, modelo 55, emitente identificado por CNPJ e 1 a 250 itens. Bloqueia declarações de tipo e entidades personalizadas, limita a profundidade a 32 níveis e aceita até 16.000 ocorrências de `<`. Não realiza validação XSD.
- O leitor compara partes da chave com CNPJ, modelo, série e número. Não verifica o dígito da chave nem a identidade do destinatário. Rejeita quantidades fracionárias e valores que exigiriam arredondamento de centavos.
- Recalcula quantidade × preço por linha e a soma de produtos. Frete, tributos e descontos não são apurados. Uma diferença entre a soma e o total da nota requer análise mesmo que seu motivo seja legítimo.
- Um pedido pode ter várias linhas na nota com o mesmo SKU e preço. A conferência integral verifica SKU, preço unitário, quantidade somada, total, cancelamento e eventual nota já conferida. Não há conciliação parcial.
- É possível corrigir o vínculo antes da conclusão. A equipe pode reavaliar o pedido, mas uma diferença persistente impede concluir a nota. Não há edição do XML, cancelamento nem substituição de uma nota pelo mesmo identificador.
- A verificação é refeita em cada decisão. O histórico retrata o momento da operação, sem atualização automática por mudanças futuras no pedido.

## Integração

A camada comum controla autenticação, idempotência, transação e auditoria. Os perfis fiscal e admin registram decisões. O perfil viewer pode consultar.

| Método e rota            | Entrada                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| GET /api/fiscal/list     | q, status, offset opcionais. Páginas de 15 registros e indicadores globais                                 |
| GET /api/fiscal/detail   | id                                                                                                         |
| POST /api/fiscal/preview | xml e orderId opcional                                                                                     |
| POST /api/fiscal/import  | xml e orderId opcional                                                                                     |
| POST /api/fiscal/review  | id, version e action. Use link com orderId, escalate com reason ou check com reason obrigatório sem pedido |

Para relatórios, agrupe `fiscal_notes` por `status`. Os valores são `pending`, `divergent`, `escalated` e `checked`. O indicador de ressalvas agrega divergentes e em revisão. `cents` é o total documental em centavos e não representa receita. `issued` contém a data local da emissão, `orderId` aponta para o pedido opcional e `updatedAt` registra a última ação em milissegundos. `lines` e `issues` contêm JSON. O módulo persiste campos extraídos, sem armazenar o XML original. Cada nova versão cria um registro em `fiscal_events` com autor, horário, justificativa, pedido, situação e diferenças.

Execute `node --test tests/fiscal.test.ts` para testar o fluxo usando SQLite em memória.
