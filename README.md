# EDY Suite

**Compras, produção e distribuição** · Simulação de funcionamento · 1.0.0-rc.1

[**Guia da candidata 1.0**](docs/entrega-v1.md) · [Arquitetura](docs/arquitetura-v1.md) · [Assistente](docs/assistente-v1.md) · [Controles](docs/controles-v1.md) · [Experimentar a demonstração](https://edy-suite.pages.dev/)

[**Assistir à demonstração · 1 min**](https://raw.githubusercontent.com/EDY075/EDY-Suite/main/docs/images/edy-suite.mp4)

**Tecnologias** · React 19 · TypeScript · Vite · Node.js 24 · SQLite · Angular · PO UI

Uma compra de R$ 7.200 foi aprovada. O ERP gravou o documento, mas a conexão caiu antes da confirmação. Repetir a operação vai gerar uma segunda compra?

Em **Flow e EAI**, acompanhe as duas aprovações e reproduza a falha. Ao recuperar o envio, confira o número do recibo e as tentativas no histórico. Em **Simulações**, teste esse caso e outros nove em bases descartáveis.

![Mapa do ecossistema no tema Grafite](docs/images/map.png)

[Experimentar a venda](docs/cenario.md) · [Comandos do assistente](docs/assistente.md) · [Arquitetura e próximos marcos](docs/arquitetura.md) · [API](docs/contracts.md) · [Operação e backup](docs/infra.md) · [Modelo e métricas](docs/modelo.md) · [Testes e desempenho](docs/validacao-api.md) · [Interface](docs/verificacao.md) · [Vídeo histórico](docs/video.md)

## O que explorar na versão 1.0

| Área | Experimente |
| --- | --- |
| [Flow e EAI](docs/flow-v1.md) | Aprove uma compra, perca a confirmação e recupere o recibo. Abra o [processo BPMN](totvs/flow/compras.bpmn) para comparar com as regras. |
| [Protheus Lab 2.0](docs/protheus-v1.md) | Abra o recibo JSON no inspetor Angular com PO UI e mude a quantidade de um item. |
| [Indústria](docs/industry.md) | Planeje quatro coletores, interrompa a montagem e libere três unidades após inspeção. |
| [Control Center e Segurança](docs/controles-v1.md) | Confira as mensagens sem resposta, aprovações vencidas e sessões da empresa. |
| [Assistente e MCP](docs/assistente-v1.md) | Peça um relatório de riscos e autorize tarefas de acompanhamento. Consulte a documentação por assunto. |
| [Infraestrutura opcional](docs/infra-v1.md) | Envie eventos de teste, desligue a fila pelo ensaio controlado e compare os recibos depois da retomada. |

| Produção e qualidade | Simulações de operação |
| --- | --- |
| ![Fábrica](docs/images/industry.png) | ![Testes de operação](docs/images/cases.png) |

## Teste no navegador

Na [versão pública](https://edy-suite.pages.dev/#scenario), selecione **Recusa da nota fiscal**. O estoque reservou quatro coletores. Descubra por que a carga não pode sair e acompanhe a correção até o caixa. Abra a lupa e peça **Executar venda completa em segundo plano** para acompanhar outra venda enquanto navega. Acesse **Execuções** para revisar o resultado.

Os 13 painéis da candidata usam uma base SQLite de exemplo dentro da aba. Use somente dados de demonstração. A execução web depende da aba e usa o catálogo local de comandos. No servidor Node, a fila persiste sem o navegador e o classificador Qwen é opcional. O mapa representa o papel dos produtos na operação. A simulação de uma venda não altera as instalações independentes de [Enterprise](https://github.com/EDY075/EDY-Enterprise), [CRM](https://github.com/EDY075/EDY-CRM) ou [Help Desk](https://github.com/EDY075/EDY-HelpDesk).

| Névoa                               | Ardósia                               |
| ----------------------------------- | ------------------------------------- |
| ![Névoa](docs/images/map-light.png) | ![Ardósia](docs/images/map-slate.png) |

## Rodar localmente

[Baixe o código em ZIP](https://github.com/EDY075/EDY-Suite/archive/refs/heads/main.zip) e extraia a pasta ou clone o repositório pelo terminal.

```sh
git clone https://github.com/EDY075/EDY-Suite.git
cd EDY-Suite
```

Instale o Node.js 24 atualizado, com npm. Na raiz do repositório, execute os comandos abaixo.

```sh
npm ci
npm ci --prefix totvs
npm run build
npm run demo
```

Abra o [Ecossistema](http://127.0.0.1:3410/#scenario). A primeira inicialização cria uma base de simulação persistente na pasta `data`. A demonstração permite alterações sem login e deve permanecer local. Para testar permissões individuais, use `npm run stack:up` e consulte o [guia do ambiente autenticado](docs/infra.md).

Para experimentar a versão estática com dados isolados na aba, execute `npm run showcase` e depois `npm run preview`. Abra [a prévia local](http://127.0.0.1:3420/). O inspetor Angular fica em [Protheus Lab](http://127.0.0.1:3420/protheus/index.html).

## Experimente a venda

Escolha **Recusa da nota fiscal** e clique em **Iniciar venda**. Siga uma etapa por vez ou ative **Executar automático**. A nota tem cinco unidades e o pedido tem quatro. A equipe precisa corrigir a quantidade antes de liberar a carga. O recibo preserva a primeira tentativa.

![Conferência do pedido no tema Grafite](docs/images/refusal.png)

Ao final, abra **Conferir indicadores**. O Intelligence diferencia o valor do pedido, a conta a receber e o dinheiro recebido. A [Central](http://127.0.0.1:3410/#hub) permite voltar ao percurso pela referência da venda. O mapa e a simulação usam recibos locais, sem comunicação com a TOTVS.

## Operar os quatro coletores manualmente

O exercício abaixo usa um pedido independente, fora do percurso guiado.

1. Na Central, escolha **PV-00001 · Horizonte Distribuição**. Em Pedidos, confira as quatro unidades de COL-100, a R$ 375,00 cada.
2. Em **Protheus Lab**, use **Preparar** e **Simular pedido**. Abra o recibo para consultar o mapeamento de cliente e produto.
3. No **Warehouse**, reserve o pedido. A quantidade disponível cai de 92 para 88. As 92 unidades ainda estão no armazém. Confirme a separação.
4. Em **Fiscal**, abra **Importar XML**, selecione **Usar exemplo**, analise o arquivo, registre a nota 4123 e confirme a conferência.
5. Na **Logística**, despache o pedido com uma transportadora, um código de rastreio único e o prazo. A quantidade física cai para 88. Registre uma ocorrência e confira a tarefa criada na Central.
6. Pressione **Ctrl K** e pergunte “Onde está o PV-00001?”. Registre o comprovante de entrega em Logística e repita a consulta. O status muda para entregue.

O percurso pressupõe uma base recém-inicializada. Se o pedido já tiver avançado, use outro confirmado ou crie uma venda. O XML de exemplo corresponde ao PV-00001.

## Como as áreas trabalham juntas

```mermaid
flowchart LR
  CRM[CRM] -->|CSV| Venda[Pedidos]
  Venda -->|Simulação| Lab[Protheus Lab]
  Venda -->|Envio local| Connect[Connect]
  Venda --> Grupo[Pedidos agrupados]
  Grupo -->|Parcelas| WMS
  TMS -->|Devolução conferida| WMS
  Venda --> WMS[Warehouse]
  Venda --> Fiscal[Fiscal]
  WMS --> TMS[Logística]
  Fiscal & TMS -->|Exceções| Central[Central e tarefas]
  Flow[Flow] -->|Resumo| Central
  Venda & WMS & Fiscal & TMS --> BI[Intelligence]
  Enterprise[Enterprise] -->|CSV| BI
  Help[Help Desk] -->|JSON| BI
  Central --> Assistente[Assistente local]
  Assistente -->|Confirmação| Fila[Fila persistente]
  Fila -->|Execução por etapa| Percurso[Simulação da venda]
  Percurso -->|Recebimento| BI
```

| Área                                       | O que experimentar                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| [Pedidos](docs/images/sales.png)           | Importar empresas do CRM, calcular o total, criar um pedido, enviar ao Connect local e repetir o envio sem criar outra execução |
| [Pedidos agrupados](docs/batches.md)       | Reunir produtos, acompanhar remessas parciais e registrar a devolução de uma parcela entregue                                   |
| [Monitoramento](docs/seguranca.md)         | Verificar reservas, envios pendentes, histórico e falhas da própria empresa com perfil de administração                         |
| [Protheus Lab](docs/lab.md)                | Mapear cliente, loja e produto por empresa e filial. Examinar o recibo imutável, JSON e exemplo AdvPL                           |
| [Warehouse e Logística](docs/logistica.md) | Receber, reservar, liberar, separar, despachar, registrar incidentes e comprovar entregas                                       |
| [Fiscal](docs/fiscal.md)                   | Conferir itens, quantidade e valor em XML. Identificar divergências e encaminhar revisões                                       |
| [Intelligence](docs/bi.md)                 | Filtrar por período, alternar volume e valor, carregar vendas do Enterprise e chamados do Help Desk e exportar o resumo         |
| [Central](docs/arquitetura.md)             | Manter o pedido selecionado ao mudar de área, abrir tarefas, consultar o Connect e acompanhar pendências do Flow                |

![Intelligence com indicadores, série de pedidos, ocupação do estoque e conferência fiscal](docs/images/bi-ok.png)

## Quando só parte da venda chegou

Abra **Pedidos agrupados** e localize **AG-00001** na base de exemplo. Uma parcela foi entregue e a outra está reservada. Ao receber de volta uma unidade da parcela entregue, registre o motivo e confirme. A unidade volta ao estoque, o grupo conserva o histórico e o Intelligence separa o bruto do valor devolvido. O estorno financeiro e a emissão fiscal ficam a cargo dos respectivos sistemas.

![Detalhe das parcelas do pedido agrupado](docs/images/group-ok.png)

## Assistente em português

Abra a lupa e peça **Executar venda completa em segundo plano**. Confira o resumo e confirme. Continue trabalhando em outro painel. Ao terminar, abra **Execuções** e consulte o percurso. Há [exemplos de consultas e ações](docs/assistente.md) e [novas funções da candidata](docs/assistente-v1.md).

![Resultado do assistente durante o uso do Intelligence](docs/images/jobs.png)

Na demonstração, pergunte “O que está em rota para Fortaleza?”. O assistente consulta as remessas e mostra o pedido da cidade, o rastreio e a previsão de entrega. Use **Preparar tarefa** para revisar o texto e a área antes da confirmação.

![Pergunta roteada pelo adaptador local para Logística](docs/images/llm.png)

Há duas formas de localizar a área. Referências explícitas seguem regras e o classificador local pode encaminhar perguntas em linguagem natural. A API controla as permissões, os filtros e a execução das ações confirmadas. A base Qwen2.5 de 0,5 bilhão de parâmetros recebeu um ajuste LoRA para nove áreas. O modelo sozinho classificou corretamente 84 de 90 perguntas no teste histórico. No conjunto novo, acertou 46 de 54, uma a menos que o adaptador anterior. Consulte [dados, reprodução e limitações](docs/modelo.md). Sem pesos, a aplicação continua com busca por regras.

## Verificar a entrega

| Comando                    | Finalidade                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm run showcase`         | Gerar em site/ apenas os arquivos da simulação para hospedagem estática                                        |
| `npm run test:showcase`    | Conferir os 13 painéis, a separação entre abas e o registro de pagamento no pacote compilado                  |
| `npm run journey`          | Executar pelo terminal uma venda completa até a entrega em base temporária, com conferência da nota e rastreio |
| `npm run verify`           | TypeScript, build, testes do domínio e Playwright com Chrome local. A CI usa Chromium                          |
| `npm run access`           | Entrar e sair pelo navegador com os nove perfis em uma base descartável                                        |
| `npm run bench`            | Carga em loopback com SQLite em memória e conferência de saldos                                                |
| `npm run contracts`        | Reproduzir o [ensaio de venda e aprovação de compra](docs/homologacao.md) com dados fictícios                  |
| `npm run connect`          | Testar com a cópia de EDY Connect instalada ao lado deste repositório em servidor isolado                      |
| `npm run bridges`          | Verificar os formatos a partir das cópias locais de CRM, Help Desk e Enterprise                                |
| `npm run test:model`       | Verificar três consultas na API com o modelo local e o adaptador treinado                                      |
| `npm run backup -- --demo` | Gravar uma cópia consistente da demonstração e conferir a integridade                                          |
| `npm run stack:up`         | Construir e iniciar o ambiente autenticado no Docker                                                           |

## Escopo do piloto

A instalação autenticada separa as empresas em arquivos SQLite. Cada venda agrupada admite até 20 parcelas com um produto e uma remessa por parcela. A demonstração aberta usa uma empresa de demonstração. Veja o [guia de identidade](docs/identity.md), os [controles de acesso](docs/seguranca.md) e o [ensaio de recuperação](docs/recovery.md). O Connect e o Flow usam ambientes locais independentes. As pontes com CRM, Enterprise e Help Desk utilizam arquivos. O laboratório simula a integração com o Protheus, e o Fiscal faz conferência interna. Não há homologação da TOTVS, transmissão à SEFAZ ou integração de rastreio com transportadoras.

A [arquitetura](docs/arquitetura.md) lista os critérios para o piloto e os próximos testes de homologação e operação empresarial. As chaves, bases, cópias de segurança, pesos e arquivos de produção audiovisual permanecem fora do Git.
