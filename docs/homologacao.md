# Pré-homologação de venda e compra

O [ensaio local](../scripts/contracts.ts) compara dois documentos independentes em um cenário reproduzível. Ele dispensa credenciais, PostgreSQL e rede após a instalação das dependências.

```sh
npm run contracts
node --test tests/contracts.test.ts
```

Com os contratos válidos, o primeiro comando grava `.cache/contracts/ensaio-v1.json`. Cada execução substitui esse relatório local. Se o processo falhar, descarte o relatório anterior para fins de aceite. O arquivo contém apenas os exemplos do ensaio. A repetição gera o mesmo conteúdo porque os horários internos do SQLite ficam fora da exportação.

## Venda de quatro coletores

A Suite inicia uma base SQLite em memória, seleciona o PV-00001 e chama o [Protheus Lab](lab.md) duas vezes. O histórico deve preservar um único recibo SIM-LAB-000001. Compare o bloco `sale.command` com a empresa, filial e versões do pedido e dos mapeamentos. O bloco `sale.payload` vem do recibo gravado. O ensaio confere cliente, loja, produto, preço e quantidade contra os dados do pedido e seus vínculos. Quatro unidades de R$ 375,00 resultam em 150.000 centavos.

O Lab exporta um exemplo AdvPL no recibo. O [exemplo TL++](totvs/EDYLAB.tlpp) repete apenas a conferência aritmética dessa parcela com variáveis locais. A [referência de TL++ da TOTVS](https://centraldeatendimento.totvs.com/hc/pt-br/articles/56867342242835-Cross-Segmentos-TOTVS-Backoffice-Linha-Protheus-ADVPL-Linguagem-TLPP-ou-TL) orienta o uso do cabeçalho e da tipagem. O exemplo aguarda compilação em ambiente autorizado. O retorno esperado é verdadeiro com os valores fornecidos e falso ao trocar apenas o total para 150001.

## Compra de R$ 7.200,00

SC-0007 representa uma solicitação de compra fictícia. O cenário reproduz o formato documentado no EDY Flow em `docs/connect.md`, a alçada de `shared.ts`, os campos de `server/workflow.ts` e a chave de `server/outbox.ts`. Só `purchase.payload` corresponde ao corpo do evento de compra enviado ao EDY Connect. Os demais campos servem à conferência local. A compra tem identificador próprio e não deriva da venda.

Neste cenário sem revisões, gestão aprova a versão 1 e financeiro aprova a versão 2 para valores acima de R$ 5.000,00. O ensaio verifica empresa, sequência, chave do evento, centro de custo, fornecedor e valor. Os [testes](../tests/contracts.test.ts) cobrem o limite em centavos e divergências. Os dados de aprovação foram definidos no roteiro. O processo real do Flow e a fila do Connect ficam fora dessa execução. Ao alterar esses contratos, revise o cenário e execute o ensaio de interoperabilidade próprio do Flow em ambiente de teste.

## O que falta validar com os responsáveis

| Frente     | Evidência necessária para aceite                                                                                                                                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protheus   | Confirmar versão, dicionário, empresa, filial, loja, cadastros e regras comerciais. Compilar os exemplos em homologação, aprovar o mapeamento e reconciliar um pedido de teste com o identificador devolvido pelo destino.          |
| Fluig      | Confirmar processo publicado, versão, campos, grupos de aprovação, autenticação e política de alçadas. Executar aprovação, devolução e rejeição em ambiente de teste e conferir o histórico no destino.                             |
| Integração | Correlacionar evento, chave e recibo do Connect com a referência efetiva no destino. Repetir a entrega em homologação e verificar a ausência de duplicatas. Registrar o responsável, o resultado, as versões e a data sem segredos. |

O arquivo local comprova a coerência dos exemplos da Suite. A aprovação pela TOTVS e o funcionamento em uma instalação específica continuam pendentes.
