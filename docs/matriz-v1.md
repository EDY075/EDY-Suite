# Validação do portal estático da EDY Suite 1.0 RC

## Reprodução

Na raiz, use Node.js 24 atualizado, dependências instaladas e Chrome local. Em CI com a variável `CI` definida, instale o Chromium do Playwright. O teste usa porta efêmera em loopback e contexto isolado. A cópia em `.cache/matrix-v1/site/` permite recompilar o produto sem interferir no teste em andamento.

```sh
npm ci
npm ci --prefix totvs
npm run showcase
node tests/matrix-v1.mjs
```

O [teste](../tests/matrix-v1.mjs) gera as capturas em `.cache/matrix-v1/` e detalha os resultados em `.cache/matrix-v1/report.json`. Todos os dados são de simulação.

## Resultado de 21 de dezembro de 2026

O pacote testado mostrou 16 entradas no mapa. Foram executadas **393 combinações de tela, tema e tamanho** e **21 análises axe** em desktop com as regras WCAG A e AA de 2.0 e 2.1. Não houve estouro horizontal detectado nos elementos examinados, violação nas análises, exceção de página nem solicitação externa ou à API. Esses testes cobrem uma parte dos requisitos de acessibilidade.

| Ensaio                    | Resultado observado                                                                                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compra de R$ 7.200        | O campo com 90 caracteres manteve o rascunho ao alternar de aba e ao atualizar. A aprovação da gestão exigiu uma segunda decisão do financeiro.                                                |
| Destino indisponível      | A tentativa falhou. A tentativa seguinte perdeu a confirmação. O Control Center identificou a compra pendente. A terceira tentativa recuperou o mesmo recibo SIM-ERP-000001.                   |
| Recusa e paginação        | Três caracteres mantiveram a recusa desabilitada. Com justificativa válida, a compra foi recusada. A décima sexta compra abriu uma segunda página sem criar uma página vazia em Mensagens EAI. |
| Segurança e monitoramento | As duas abas carregaram os respectivos controles com a solicitação pendente.                                                                                                                   |
| Laboratório               | Os dez ensaios emitiram resultados. Uma nova execução foi acionada com Enter.                                                                                                                  |
| Assistente                | A consulta de riscos exibiu os registros sem botão de execução. A solicitação de tarefas exigiu confirmação explícita. A tarefa foi concluída. Escape fechou o diálogo de consulta.            |

## Resoluções e variações

Nove estados foram verificados em 37 configurações cada. Outros doze estados foram amostrados em cinco configurações cada, alternando Grafite, Névoa e Ardósia. A opção de movimento reduzido permaneceu ativa.

- Celular e tablet em 320×568, 360×800, 390×844, 430×932, 844×390, 768×1024, 820×1180 e 1024×768.
- Notebook e desktop em 1024×600, 1280×720, 1280×800, 1366×768, 1440×900, 1536×864, 1920×1080, 2560×1440 e 3840×2160.
- Vizinhanças de 360, 370, 560, 660, 760, 800, 960, 1100 e 1210 pixels de largura. Cada limite foi testado um pixel abaixo e um acima com altura 820.
- Texto raiz a 200% em 390×844 e 640×480. As larguras estreitas também simulam o espaço disponível com zoom alto.

## Limites

A inspeção das capturas de 390 pixels no pacote de 19h44 identificou uma sobreposição transitória do aviso de indisponibilidade ao botão JSON, por até 3,2 segundos. O teste de largura não detecta esse tipo de sobreposição. A coordenação transferiu o aviso do Flow para o próprio painel. A captura refeita em 390 pixels mostrou o aviso acima da lista e o JSON livre. Uma segunda execução das 393 combinações e das 21 análises axe passou no pacote atualizado.

O ensaio usa Chrome automatizado no Windows com o perfil da demonstração. Não mede escala do Windows, zoom nativo, teclado virtual, dispositivos físicos, leitor de tela ou outros motores. A resolução real do usuário não foi consultada. O acesso autenticado possui ensaios próprios em [tests/access.mjs](../tests/access.mjs). As avaliações do [módulo industrial](industry.md) e do [inspetor Angular](protheus-v1.md) são independentes.
