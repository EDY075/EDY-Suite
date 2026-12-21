# Protheus Lab 2.0 · Conferência de pedidos

O [inspetor Angular](../totvs/src/main.ts) abre o documento edy.lab.v1 exportado pelo [Lab](lab.md). Os botões de ação e os valores do resumo usam PO UI. O tema inicial acompanha a preferência da Suite no mesmo domínio. A mudança no inspetor é local. A simulação trabalha com cópias na memória da aba. Use dados de demonstração.

## Conferir uma divergência

1. No Protheus Lab, selecione a empresa 01 e a filial 01. Prepare PV-00001 e simule o pedido. Clique em **Exportar JSON**.
2. Abra o inspetor e clique em **Importar JSON**. O arquivo tem limite de 64 KiB. Também é possível escolher **Abrir exemplo** para usar os quatro coletores de R$ 375,00.
3. Busque C6_QTDVEN e troque a quantidade de 4 para 5. O total calculado sobe para R$ 1.875,00. Limpe a busca para ver o campo divergente. O download fica bloqueado.
4. Clique em **Restaurar** para retornar ao documento recebido ou corrija o valor do total para 187500 centavos e baixe a cópia. Não há alteração do recibo, do ERP ou do estoque.

A [estrutura executável](../totvs/src/contract.ts) mapeia empresa e filial, cliente e loja do cabeçalho SC5, produto, quantidade e preço de uma única parcela SC6. A conferência cobre a estrutura, os códigos, as casas decimais e o total em centavos. A estrutura exportada é igual para a prévia e para um recibo. Autenticidade, cadastros, limites SX3, alçadas e lançamento no destino dependem de validação em uma instalação autorizada.

## Executar localmente

Use Node 24 atualizado, Python 3.12 e as dependências da raiz. Rode na raiz do repositório.

```sh
npm ci --prefix totvs
npm run build --prefix totvs
npm test --prefix totvs
npm run matrix --prefix totvs
npm start --prefix totvs
```

Abra [o inspetor](http://127.0.0.1:3421). Para o host, o script [mount](../totvs/mount.mjs) copia a saída de totvs/dist/browser para uma compilação nova. Execute uma vez por destino após o Vite, se a integração ainda não tiver feito a cópia. Use `node totvs/mount.mjs dist` ou `node totvs/mount.mjs site`. A página fica em `/protheus/index.html`. O arquivo de licenças integra o HTML e a política de conteúdo bloqueia conexões pelo inspetor empacotado.

## Migrar a conferência

A [especificação OpenAPI](../totvs/openapi.json) descreve uma operação de leitura. A versão [AdvPL](../totvs/sources/EDYADV.prw) usa WSRESTFUL e a versão [TL++](../totvs/sources/EDYTL.tlpp) usa a anotação Get e um conversor numérico tipado. São dois caminhos independentes para conferir a mesma parcela. O demonstrador limita quantidade e unitário a seis dígitos e o total a doze, todos inteiros positivos em texto sem zeros à esquerda. Esses limites são específicos deste ensaio.

```http
GET /EDYADV/conferir?qtd=4&unitario=37500&total=150000
GET /edytl/conferir?qtd=4&unitario=37500&total=150001
```

A primeira resposta prevista é `{"status":"ok","expected":150000}`. A segunda aponta `{"status":"mismatch","expected":150000}`. Entrada inválida produz `{"status":"invalid"}`.

```sh
python totvs/python/check.py
python -m unittest discover -s totvs/python -v
```

O [comparador](../totvs/python/check.py) reproduz em Python as duas estratégias e as compara com [15 casos](../totvs/cases.json) de resultado conhecido. Os testes incluem mais 24 combinações de quantidade e preço. Este ensaio não compila nem executa fontes proprietários.

Para a etapa de homologação, compile cada fonte no respectivo ambiente REST autorizado e confira o caminho configurado, a autenticação e o formato retornado. Execute cada caso com os parâmetros de query do arquivo, codificados para URL. Guarde apenas os corpos de resposta sob as chaves advpl e tlpp. Cada chave contém um objeto indexado pelos nomes dos 15 casos. Rode `python totvs/python/check.py --captures .cache/respostas.json`. O comparador rejeita casos ausentes e respostas divergentes. O [roteiro TIR](../totvs/python/tir_reference.py) consulta o número do pedido e o cliente na rotina de homologação. Exige TIR e configuração privada fora do repositório. Ajuste empresa, filial, rotina, filtros e rótulos ao ambiente antes de executar. Os fontes AdvPL e TL++ e o TIR aguardam esse ambiente.

## Evidências locais

O [teste de integração](../tests/totvs.test.ts) usa SQLite em memória e compara os documentos reais gerados pelo serviço do Lab com o resultado da importação e exportação. A [matriz automatizada](../tests/totvs-matrix.mjs) executou 138 combinações em Chrome isolado, sem transbordamento detectado. São 23 tamanhos de 320 × 568 a 3840 × 2160, incluindo retrato, paisagem e os limites de 540 e 810 px, três temas e texto a 100% e 200%. As seis verificações axe cobriram larguras de 390 e 1440 px nos três temas. Também passaram importação, exportação, arquivo inválido, limite de tamanho, busca vazia, restauração e navegação por teclado. Os resultados ficam em `.cache/totvs/results.json` junto das capturas. Testes em dispositivos físicos, zoom nativo e teclado virtual permanecem pendentes.

As referências técnicas são [PO UI](https://github.com/po-ui/po-angular), [REST em AdvPL](https://centraldeatendimento.totvs.com/hc/pt-br/articles/360020555111-Cross-Segmento-TOTVS-Backoffice-Linha-Protheus-ADVPL-Em-um-WS-REST-definir-a-quantidade-de-informa%C3%A7%C3%A3o-retornada-em-um-m%C3%A9todo-GET), [REST em TL++](https://centraldeatendimento.totvs.com/hc/pt-br/articles/56889407302547-Cross-Segmentos-TOTVS-Backoffice-Linha-Protheus-ADVPL-Cria%C3%A7%C3%A3o-de-API-REST-em-TLPP-REST-TLPPCore) e [TIR Webapp](https://totvs.github.io/tir/webapp.html).
