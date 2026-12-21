# EDY Protheus Lab

O laboratório transforma pedidos da suíte em exemplos de dados para integração e gera recibos locais. Os pedidos e o estoque permanecem sob responsabilidade dos respectivos módulos. Não há transmissão à TOTVS, execução de código, homologação ou dependência de ambiente Protheus.

## Como experimentar

1. Com perfil de laboratório ou administrador, abra Protheus Lab e mantenha empresa e filial em `01`. Em uma demonstração recém-criada, escolha **Preparar** no primeiro pedido.
2. Confira o cliente, a loja e o produto em **Prévia JSON**. O primeiro pedido contém quatro unidades a R$ 375,00 e soma R$ 1.500,00.
3. Clique em **Simular pedido**. Guarde o número do recibo, feche o diálogo e pesquise esse número em **Simulações**. **Ver recibo** permite exportar o JSON gravado ou baixar um exemplo AdvPL que apenas monta os dados em memória.
4. Troque a filial para `02`, clique em **Aplicar** e entre em **Divergências**. Prepare o pedido e informe, por exemplo, cliente `0009`, loja `03` e produto `GT-80`. Clique em **Salvar mapeamento** e depois em **Simular pedido**. Cada filial mantém vínculos e recibos próprios.
5. Altere o código do produto após simular. O registro entra em **Divergências** e continua em **Simulações**. A exportação mantém a versão registrada. Para resolver a diferença, restaure o código indicado no JSON original.

## Contrato local

A consulta `GET /api/lab/list?company=01&branch=01` aceita os parâmetros opcionais `tab` (`orders`, `issues`, `history`), `q` e `offset`. Cada página contém até 15 pedidos. Os indicadores cobrem a empresa e filial selecionadas, independentemente da pesquisa. A origem é sempre o conjunto de pedidos da suíte. Empresa e filial designam o destino simulado.

As ações `POST /api/lab/map` e `POST /api/lab/simulate` recebem `company`, `branch`, `id`, `version`, `customerVersion` e `skuVersion` da linha consultada. O mapeamento recebe também `client`, `store` e `product`. Os campos de controle de versão evitam sobrescrever uma alteração concorrente. Ao receber conflito de versão, feche o diálogo e reaplique os filtros antes de editar. A suíte gerencia a sessão, a chave de idempotência, a transação e a auditoria.

- `lab_clients` associa o nome do cliente ao par cliente/loja. Nomes iguais compartilham o mesmo vínculo nesta base de demonstração.
- `lab_products` associa o SKU ao código de destino. A alteração afeta outros pedidos com o mesmo SKU na mesma empresa e filial.
- `lab_receipts` guarda uma cópia imutável do JSON, operador e horário por empresa, filial e pedido. Repetir a simulação sem divergência devolve o recibo existente.
- Pedidos cancelados, sem código, com valores inválidos ou com divergência em relação ao recibo ficam bloqueados para nova simulação.

## Limites do exemplo

O formato `edy.lab.v1` é próprio desta suíte. Contém cabeçalho `SC5` e lista `SC6` com o único item do pedido de origem. O total é calculado em centavos inteiros e o preço unitário é exibido com duas casas decimais no JSON. A nomenclatura dos campos de venda segue referências do [SIGAFAT sobre pedidos](https://centraldeatendimento.totvs.com/hc/pt-br/articles/56867217025171-Cross-Segmentos-Backoffice-Protheus-SIGAFAT-Como-faturar-realizar-documentos-de-sa%C3%ADda) e do [SIGAFAT sobre preços](https://centraldeatendimento.totvs.com/hc/pt-br/articles/56892589525011-Cross-Segmentos-TOTVS-Backoffice-Linha-Protheus-Faturamento-SIGAFAT-Funcionamento-do-par%C3%A2metro-MV-NDESCTP). O exemplo `.prw` não foi compilado em um ambiente TOTVS. Para integração real seria necessário validar o dicionário, os identificadores dos cadastros e as regras do ambiente de destino.

Execute `node --test tests/lab.test.ts` para verificar o comportamento com SQLite em memória.
