# EDY Intelligence

O painel reúne os pedidos, as reservas do Warehouse, o estágio das entregas e o registro de notas fiscais da mesma base da suíte. Cada indicador no topo abre a respectiva área. Use o filtro de período e alterne **Valor** e **Volume** para investigar as entradas. Ao selecionar uma barra, aparecem início, fim, quantidade e valor do intervalo. Selecionar uma etapa mostra o montante daquele grupo.

## Critérios de leitura

- A janela móvel termina no instante da consulta. O limite inicial é exclusivo e o final é inclusivo. Em 24 horas há seis blocos de quatro horas. Em sete dias há sete blocos de 24 horas. Em 30 dias há dez blocos de 72 horas.
- Os pedidos entram pela data de criação. Os valores em centavos usam quantidade × preço unitário do pedido. A série e o total excluem cancelamentos. O gráfico de etapas apresenta a situação atual inclusive dos cancelados, com proporções sobre todos os pedidos do período.
- Em trânsito e entregues contam a situação atual dos pedidos criados no intervalo. Uma entrega de hoje de um pedido anterior ao início da janela fica fora desses indicadores.
- A conferência fiscal considera notas registradas no intervalo. Pendente, divergente e em revisão contam para o total a conferir.
- O estoque é o saldo atual. Disponível equivale ao físico menos a quantidade reservada. A lista mostra os cinco produtos com maior proporção reservada e saldo físico positivo.
- A exportação em CSV contém os totais, as séries, a composição por estado, o saldo de estoque e os resumos importados. O arquivo usa UTF-8 com BOM, ponto e vírgula, datas ISO em UTC e valores monetários em centavos. Não contém nomes de clientes, colunas de texto enviadas pelos usuários ou referências de funcionários.

## Integrações por arquivo

Em **Importar dados**, escolha a origem, selecione o arquivo UTF-8 e confirme em **Importar resumo**. Na demonstração, **Usar exemplo** seleciona um arquivo fictício. Só o administrador importa. Um usuário de leitura pode consultar e exportar o relatório agregado.

O painel armazena o último resumo por origem. Ele aparece separado dos indicadores locais e permanece igual ao mudar o período. Uma nova importação substitui a anterior. Para analisar outra filial, gere o arquivo na filial desejada. A suíte não soma arquivos de filiais nem realiza conciliação por pedido.

| Origem         | Contrato de entrada                                                                                                 | Resumo                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| EDY Enterprise | Relatório de vendas CSV com as sete colunas originais na ordem exportada. Valores em reais sem separador de milhar. | Vendas totais, abertas, faturado e saldo a receber das faturadas.                    |
| EDY Help Desk  | Envelope JSON v1, origem edy-helpdesk, conjunto Tickets e recordCount correspondente à lista records.               | Chamados totais, abertos e críticos em aberto. Resolved e Closed saem da fila ativa. |

O importador rejeita duplicatas no mesmo arquivo, divergências de saldo, cabeçalho incorreto, estados desconhecidos e contagem de chamados divergente. A tela aceita até 450 kB. O servidor limita a 450 mil caracteres e cinco mil registros por transmissão, além do limite de corpo da API. Dados de origem são processados em memória. A tabela bi_feeds guarda fonte, versão, instante da carga e totais. A auditoria e a idempotência seguem a camada comum da suíte.

## Contrato HTTP e verificação

- `GET /api/bi/summary?days=7` aceita 1, 7 ou 30, com padrão de sete dias. Retorna `start`, `now`, `days`, `totals`, `stages`, `timeline`, `products`, `fiscal` e `feeds`.
- `POST /api/bi/import` exige chave de idempotência e corpo `{source, version, content}`. A origem é `enterprise` ou `helpdesk`. A versão começa em zero. Use o número da última leitura para substituir o resumo. Uma versão desatualizada devolve HTTP 409.
- Execute `node --test tests/bi.test.ts` para verificar as janelas, o controle de acesso, o cálculo financeiro, os formatos das duas fontes e a persistência de agregados em SQLite isolado.
