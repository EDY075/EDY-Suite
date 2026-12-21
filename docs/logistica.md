# EDY Warehouse e EDY Logística

Os módulos compartilham o cadastro de produtos e os pedidos do Comercial. Um pedido movimenta um SKU em um endereço. A demonstração usa rastreio informado pelo operador e comprovante textual. A conexão com transportadoras, a assinatura digital e o despacho parcial ficam fora desta versão.

## Teste com os dados da demonstração

1. No Warehouse, abra **Separação** e procure `PV-00001`. O pedido usa quatro coletores. Em **Estoque**, o produto `COL-100` começa com 92 unidades físicas e nenhuma reserva.
2. Use **Reservar** e confirme. Restam 88 disponíveis. Use **Liberar** para retornar à fila ou **Separar** para encaminhar o pedido à expedição. A separação mantém a reserva.
3. Em Logística, selecione **A despachar**, localize o pedido e clique em **Despachar**. Informe transportadora, código de rastreio único e prazo de 1 a 90 dias corridos. A saída reduz o estoque físico para 88 e zera a reserva deste pedido.
4. Em **Registrar evento**, informe uma atualização de rota ou uma ocorrência. Remessas em trânsito com prazo excedido também aparecem em **Em atraso**.
5. Clique em **Entregar** e registre o comprovante. O botão **Rastreio** abre os eventos em ordem decrescente, com data e operador. Em **Movimentações** no Warehouse, pesquise o número do pedido para conferir a reserva, a separação e a saída.
6. Para testar uma reposição, use **Novo produto** e depois **Registrar entrada** em **Estoque**. A origem da entrada é obrigatória. O preço do cadastro é informado em reais, com até duas casas decimais.

## Contrato HTTP

Leituras paginadas usam `q`, `offset` e `limit` (15 por padrão, até 100). O total reflete a busca. Os indicadores abrangem a operação inteira.

| Método | Caminho                                           | Parâmetros                                                |
| ------ | ------------------------------------------------- | --------------------------------------------------------- |
| GET    | /api/wms/orders                                   | status opcional em confirmed, reserved ou picked          |
| GET    | /api/wms/products                                 | Busca SKU, nome ou endereço                               |
| GET    | /api/wms/history                                  | Busca produto, endereço, pedido ou observação             |
| GET    | /api/tms/orders                                   | status opcional em picked, shipped, late ou delivered     |
| GET    | /api/tms/history                                  | id do pedido                                              |
| POST   | /api/wms/create                                   | sku, name, location, cents, qty                           |
| POST   | /api/wms/receive                                  | id e version do produto, qty, note                        |
| POST   | /api/wms/reserve, /api/wms/release, /api/wms/pick | id e version do pedido                                    |
| POST   | /api/tms/ship                                     | id e version do pedido, carrier, tracking, days           |
| POST   | /api/tms/event                                    | id e version do pedido, kind (progress ou incident), note |
| POST   | /api/tms/deliver                                  | id e version do pedido, proof                             |

O servidor deve executar cada comando dentro da transação comum da suíte. Uma versão desatualizada produz HTTP 409. Atualize a lista antes de decidir se ainda deve executar a operação. Os perfis wms e tms gravam apenas no respectivo módulo. O administrador pode operar ambos.

## Verificação

Execute `node --test tests/logistics.test.ts` para verificar o fluxo em SQLite em memória. A massa inicial representa uma posição de estoque já consolidada, incluindo pedidos em andamento. A trilha detalhada por pedido começa com os movimentos realizados após a carga.
