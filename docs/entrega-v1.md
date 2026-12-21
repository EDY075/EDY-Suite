# EDY Suite 1.0.0-rc.1 · Guia da entrega

A candidata de 21/12/2026 reúne 13 painéis, um mapa com 16 entradas e dez situações reproduzíveis. O [portal público](https://edy-suite.pages.dev/) executa a demonstração no navegador, com dados isolados por aba. A demonstração é independente, com operações externas simuladas.

## Visita guiada

Na prévia, abra **Flow e EAI**. Solicite uma compra de R$ 7.200. Aprove pela gestão e pelo financeiro. Na aba **Mensagens EAI**, escolha **Perder confirmação**. Anote o recibo. Selecione **Recuperar envio** e confira a mesma referência com duas tentativas. Abra o histórico para revisar quem tomou cada decisão.

Em **Indústria**, planeje quatro coletores no centro A, reserve os insumos, inicie a montagem e registre uma falha no sensor. Após o reparo, termine a montagem, aprove três coletores e libere o lote. Na demonstração nova o saldo passa de 92 para 95. Para ver o resultado sem alterar o estoque da sua aba, abra **Simulações** e escolha **Parada industrial**.

Abra a lupa e peça **Relatório de riscos**. Confira os pedidos citados. Para gerar tarefas, escolha **Abrir tarefas do relatório de riscos**, leia a proposta e autorize a execução. Acompanhe o resultado em **Execuções**.

## As dez etapas

| Etapa | Evidências | Limite de aceite |
| --- | --- | --- |
| 1. Estrutura | [Prompt](../PROMPT-EDY-SUITE-1.0.md), [responsáveis](agent-work.md), [arquitetura](arquitetura-v1.md) | Candidata 1.0 RC1 para o portal e a execução local. |
| 2. Protheus Lab | [Inspetor e comparação](protheus-v1.md), [contrato REST](../totvs/openapi.json), [AdvPL](../totvs/sources/EDYADV.prw), [TL++](../totvs/sources/EDYTL.tlpp) | Angular e PO UI executados. Os 15 vetores foram comparados em Python. Compilação no AppServer e execução em TIR pendentes de ambiente autorizado. |
| 3. Integrações | [BPMN, Fluig e EAI](flow-v1.md), [EDY Connect](../scripts/connect.ts) | Contratos locais, duas alçadas e fila idempotente. Fluig e Protheus simulados. |
| 4. Infraestrutura | [Oito serviços e Terraform](infra-v1.md), [controles](controles-v1.md) | Oito serviços em Docker local. O Keycloak autentica o cliente de serviço. O Terraform gera o painel de monitoramento. |
| 5. Assistente | [Consultas, memória, execução e MCP](assistente-v1.md) | Recuperação lexical com fonte e respostas preparadas. O MCP local permite consultas. O classificador opcional Qwen usa o adaptador da 0.4 sem treino adicional. |
| 6. Fábrica | [MRP, ordens, manutenção e qualidade](industry.md) | Lista fixa de materiais de um nível, dois centros e lotes com consumo FIFO. |
| 7. Segurança | [Permissões e revisão defensiva](controles-v1.md) | Nove perfis, MFA e isolamento testados. A revisão de código não certifica produção. |
| 8. Simulações | [Dez experiências](../server/cases.ts), [testes](../tests/cases.test.ts) | Bases temporárias separadas. O ensaio de conflito reproduz uma versão obsoleta. |
| 9. Validação | [Matriz responsiva](matriz-v1.md), [Pact, carga e restauração](infra-v1.md) | As medições de carga foram realizadas em ambiente local. |
| 10. Apresentação | [Interface](../README.md), [temas](temas.md) e filme privado no pacote de entrega | Sessenta segundos em Full HD, 20 tomadas do sistema, voz Cruz, legendas e assinatura RAEA. Validação em dispositivos físicos pendente. |

## Resultados locais

- 99 testes da suíte Node e quatro testes Python aprovados. A matriz principal passou em 754 combinações. A complementar passou em 393 combinações e 21 análises axe. Os ensaios isolados cobriram 152 combinações de Indústria e 138 do inspetor. Os conjuntos medem aspectos diferentes e podem se sobrepor.
- O pacote web passou pelo percurso de recusa fiscal e recebeu R$ 1.500 após a correção. Foram verificadas a navegação, a retomada da tarefa, a separação de abas e a ausência de chamadas externas nos fluxos testados.
- O ensaio de pontes importou 18 vendas do Enterprise e dois chamados do Help Desk. O teste com o Connect local enviou a mesma venda três vezes e encontrou uma execução. O CRM forneceu o cabeçalho para um exemplo sintético.
- A carga de API local usou 12 clientes concorrentes, 144 pedidos e 864 chamadas. O p95 foi 14,76 ms com SQLite em memória. No serviço de integração, a última bateria k6 passou em 200 verificações com p95 de aceite de 10,68 ms. A restauração comparou 312 eventos com a base de origem.
- O serviço opcional de classificação encaminhou as três consultas de integração esperadas. A avaliação lexical cobre 14 temas e três recusas. Consulte os [resultados do modelo anterior](modelo.md) antes de interpretar esses números.
- O filme passou nas 24 verificações de contraste do HyperFrames. Houve dois avisos de organização da linha do tempo. A decodificação cobriu 1.800 quadros sem tela preta detectada.

## Reproduzir a validação do núcleo

Na raiz, com Node 24 atualizado, Python 3.12 e Chrome local, use os comandos abaixo. Os ensaios de Docker, classificação e sistemas vizinhos têm pré-requisitos separados.

```sh
npm ci
npm ci --prefix totvs
npm run verify
npm run showcase
npm run test:showcase
npm run test:matrix
npm run test:industry
npm run test:protheus
python -m unittest discover -s totvs/python
python totvs/python/check.py
npm run bench
npm run contracts
```

Para iniciar somente a prévia compilada, execute `npm run preview` e abra [o portal local](http://127.0.0.1:3420/). Use apenas dados de teste. A simulação por aba não substitui a [instalação autenticada](infra.md).
