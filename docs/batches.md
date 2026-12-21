# Pedidos agrupados e devoluções

O comercial combina de duas a vinte parcelas em uma venda. Cada parcela tem um produto, uma quantidade e um pedido operacional. Dois produtos diferentes podem chegar em datas distintas. Para enviar o mesmo produto em duas viagens, repita o SKU e informe a quantidade de cada remessa.

## Exemplo em demonstração

1. Abra **Pedidos agrupados**. O grupo AG-00001 reúne as parcelas PV-00005 e PV-00011 do Grupo Leste na base fictícia inicial. A primeira está reservada e a segunda foi entregue. O agrupamento usa pedidos existentes e preserva o valor das vendas.
2. Clique em **Abrir grupo** e confira o valor bruto, as entregas e o saldo. Em PV-00011, escolha **Registrar devolução**. Preencha uma unidade e o motivo, assinale a confirmação física e use **Confirmar devolução**. O histórico registra o operador, o pedido, a hora, o motivo, a quantidade e o valor.
3. No **Warehouse**, confira a entrada de uma impressora IMP-310. O saldo disponível aumenta em uma unidade. A entrega original e o comprovante permanecem no histórico de Logística.
4. Abra **Intelligence** nos últimos sete dias com o perfil de administração ou visualização. Confira os 12 pedidos, R$ 25.071,00 de valor bruto, R$ 1.300,00 de valor devolvido e R$ 23.771,00 de líquido físico. O filtro de 24 horas exclui a parcela PV-00011 pela data de criação. Volte a sete dias e use **Exportar CSV** para conferir os valores em centavos. A devolução representa a entrada física da mercadoria. Um eventual estorno financeiro precisa de confirmação à parte.
5. Volte aos grupos e escolha **Novo grupo**. Preencha cliente e cidade. Escolha três coletores COL-100 e quatro leitores LEI-200. Use **Adicionar parcela** para enviar mais dois coletores em outra viagem. Confirme em **Criar grupo**.
6. A venda tem nove unidades em três parcelas, com valor bruto de R$ 2.951,00. Os atalhos do grupo usam o número do pedido para abrir a etapa correspondente no Warehouse ou em Logística, conforme o perfil. A reserva, a separação, o despacho, a entrega e o cancelamento permanecem individuais.

Os números de pedidos acima pressupõem os dados iniciais. Na base privada, os grupos só aparecem após cadastro.

## Regras de operação

| Perfil        | Acesso                                                                                |
| ------------- | ------------------------------------------------------------------------------------- |
| Administração | Consultar, criar e registrar devoluções                                               |
| Comercial     | Consultar e criar                                                                     |
| Logística     | Consultar e registrar devoluções                                                      |
| Visualização  | Consultar                                                                             |
| Demais perfis | Sem acesso ao agrupamento. O Warehouse conserva os comandos de estoque de cada pedido |

O cabeçalho em `batches` identifica cliente, cidade e data. `batch_lines` vincula um pedido a um único grupo. Os preços vêm da criação comercial de cada parcela em `orders`. Assim, o Intelligence mantém a contagem e o valor bruto por pedido operacional válido. A linha de agrupamento não acrescenta vendas nem estoque. Tanto o painel do grupo quanto o [Intelligence](bi.md) mostram a soma devolvida e o valor líquido, calculado pelo preço original das parcelas ativas menos as devoluções. Cancelamentos ficam fora dos totais.

Uma entrega parcial significa que parte das parcelas ativas já chegou ao destino. O agrupamento suporta dividir uma quantidade no cadastro. Uma parcela despachada não pode ser dividida retroativamente. As devoluções exigem uma entrega com comprovante e são limitadas à quantidade ainda em poder do cliente. Uma devolução pode ser parcial ou integral. O operador confirma somente itens já recebidos, conferidos e disponíveis para revenda.

O recibo em `batch_returns` usa o número e a versão da parcela. A atualização de versão, o lançamento de entrada no Warehouse, a reposição física e a gravação da devolução compartilham a transação da API. Repetir a mesma chave e conteúdo recupera a primeira resposta. Com uma chave nova e versão antiga, o servidor recusa a operação. O registro físico de devolução não gera estorno financeiro, nota de devolução, coleta externa ou segregação de itens danificados.

## API

Use os [contratos da Suite](contracts.md). Os exemplos abaixo representam o corpo de cada comando.

| Rota                     | Entrada                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| GET /api/batches/list    | Busca opcional por q com cliente, cidade, AG, PV ou SKU. page começa em 1 e cada página inclui até 10 grupos                     |
| GET /api/batches/detail  | id numérico do grupo e page opcional para o histórico de devoluções, com até 10 registros por página                             |
| GET /api/batches/catalog | Clientes e produtos para criação. O formulário lista até 500 produtos e 2.500 clientes, com digitação livre de cliente e cidade  |
| POST /api/batches/create | `{"customer":"Loja Centro","city":"Curitiba","lines":[{"productId":1,"qty":3},{"productId":2,"qty":4},{"productId":1,"qty":2}]}` |
| POST /api/batches/return | `{"id":11,"version":1,"qty":1,"reason":"Recebimento conferido na doca"}`                                                         |

A criação devolve `id` do grupo e `orderIds` das parcelas. A devolução usa o `id` e a `version` da parcela e devolve a versão nova. O campo `returned` corresponde ao total já devolvido daquela parcela. Cada quantidade deve ser um inteiro de 1 a 10.000, e o motivo de devolução deve ter de 5 a 240 caracteres.

## Validação

Execute `node --test tests/batches.test.ts`. Há três cenários em memória. Eles verificam o ciclo comercial e a reposição, as permissões e o rollback, e a repetição de comandos HTTP, inclusive devoluções concorrentes.

A validação visual isolada usou Chrome via Playwright, com componentes e API locais. O teste navegou pela lista, pelo diálogo de devolução, pelo histórico, pelo formulário de três parcelas, pelo detalhe e pela lista com nomes longos. Foram verificadas 210 combinações desses seis estados em 35 configurações de viewport, incluindo larguras de 319 a 3.840 pixels CSS, orientação horizontal, pontos próximos aos limites de layout e texto ampliado a 200% em 390 × 844 e 640 × 480. Nenhum transbordamento nos elementos verificados. A análise do axe no desktop desses seis estados não relatou violações nos critérios WCAG A e AA selecionados. Ainda faltam verificação em aparelhos físicos, teclado virtual, leitor de tela e zoom real de navegador.
