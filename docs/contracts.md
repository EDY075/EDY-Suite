# Contratos da plataforma

## API local

`GET /health` confirma acesso à base. `GET /api/session` devolve o perfil atual e informa se a instalação usa dados de demonstração aberta. Na interface protegida, `POST /api/auth/login` abre uma sessão com chave individual e código temporário quando configurado. A opção corporativa começa em `GET /api/auth/start`. `POST /api/auth/logout` encerra a sessão. `Authorization: Bearer <chave>` serve apenas para contas locais sem segundo fator. Consulte [identidade](identity.md). A autenticação é conferida em cada chamada. O cliente deve obter as versões na consulta anterior à operação.

Envie comandos com JSON, `Content-Type: application/json` e `Idempotency-Key` de 8 a 100 caracteres alfanuméricos, sublinhado ou hífen. A chave é estável para a mesma tentativa e nova para uma decisão diferente. A chave é dispensada nas consultas POST de prévia fiscal e assistente. As ações que alteram um documento existente normalmente enviam `id` e `version`. A versão do pedido é independente das versões de notas, produtos e mapeamentos.

| Prefixo         | GET                       | POST                                      | Dados de entrada mais usados                                                                                                       |
| --------------- | ------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `/api/hub`      | overview, services, jobs  | ask, prepare, confirm, stop, task, finish | overview recebe id do pedido e done=1 para concluídas. ask recebe text. task recebe area e title                                   |
| `/api/sales`    | list                      | create, import, cancel, send              | list aceita q e page. create exige customer, city, productId e qty. import recebe csv                                              |
| `/api/lab`      | list                      | map, simulate                             | company, branch, id, version, customerVersion e skuVersion. map inclui client, store e product                                     |
| `/api/wms`      | orders, products, history | create, receive, reserve, release, pick   | Cadastro com sku, name, location, cents e qty. Entrada por id e versão do produto, qty e note. Separação por id e versão do pedido |
| `/api/tms`      | orders, history           | ship, event, deliver                      | ship inclui carrier, tracking e days. event inclui kind e note. deliver inclui proof                                               |
| `/api/fiscal`   | list, detail              | preview, import, review                   | xml e orderId opcional. review pede action, id e version e pode incluir orderId ou reason                                          |
| `/api/batches`  | catalog, list, detail     | create, return                            | [Parcelas, paginação e devoluções](batches.md)                                                                                     |
| `/api/ops`      | overview                  |                                           | Filtros opcionais area e before. Apenas administração. [Métricas](seguranca.md) em `GET /metrics`                                  |
| `/api/scenario` | overview                  | start, advance                            | [Percurso](cenario.md) com variant no início e id mais version no avanço                                                           |
| `/api/bi`       | summary                   | import                                    | days aceita 1, 7 ou 30. import recebe source, version e content                                                                    |

O campo `simulation` da sessão identifica demonstração e sandbox. A API do percurso exige esse sinal e administração. A consulta de indicadores inclui `journeys` com quantidades, chamados e valores em centavos no período.

Para o [assistente](assistente.md), envie `{"text":"Reservar PV-00001"}` a `POST /api/hub/prepare`. O campo opcional `context` identifica o PV selecionado. Consultas devolvem fatos, instruções ou destinos. Propostas incluem `proposal.id` e `proposal.label`. Para aceitar ou interromper, envie somente `{"id":"<UUID>"}` a `POST /api/hub/confirm` ou `POST /api/hub/stop`. O UUID identifica a decisão mesmo após uma repetição. `GET /api/hub/jobs` lista as últimas 20 execuções do perfil na empresa. Os estados são `queued`, `done`, `review`, `cancelled` e `error`.

As respostas usam JSON. Em erro, a propriedade `message` explica o problema. Os códigos mais comuns são 400 para dados inválidos, 401 para autenticação, 403 para acesso negado, 404 para recurso inexistente, 409 para conflito de estado, 413 para excesso de tamanho, 429 para excesso de chamadas e 503 para envio pendente. A API limita o corpo HTTP a 650 KiB. Há limites menores por operação. Consulte [Fiscal](fiscal.md) e [Intelligence](bi.md).

## Exemplo de leitura

Com a demonstração local ativa, execute em PowerShell.

```powershell
$base = 'http://127.0.0.1:3410/api'
Invoke-RestMethod "$base/sales/list?q=PV-00001"
Invoke-RestMethod "$base/hub/overview?id=1"
Invoke-RestMethod "$base/hub/ask" -Method Post -ContentType 'application/json' -Body '{"text":"Qual o rastreio do PV-00001?"}'
```

O exemplo de escrita está em [journey.mjs](../scripts/journey.mjs). Rode `npm run journey` para executar o ciclo por HTTP em uma instância temporária. O teste valida saldo, recibo, conferência, rastreio, criação da tarefa e entrega. Por usar um banco separado, o comando é repetível.

## Extensão de módulos

O núcleo de [app.ts](../server/app.ts) inicializa as tabelas, delimita transações, aplica as permissões e registra comandos. Cada módulo de domínio expõe `init(db)`, `seed(db)`, `read(db,actor,route,query)` e `write(db,actor,route,body)`. Os métodos de domínio são síncronos. Operações de rede ficam fora da transação. O processo de inferência local é opcional.

As interfaces recebem `Props` de [shared.ts](../shared.ts). A camada visual apresenta ações permitidas e o servidor revalida a autorização. Para adicionar uma área, registre o nome, as permissões, os componentes, o roteamento da API e os testes de perfil e de versão. Para uma nova classe do modelo, atualize também os exemplos, os contratos de inferência e os conjuntos de validação e teste.

A base usa centavos inteiros e marcas de tempo em milissegundos. A data de emissão fiscal é preservada no calendário da nota. Evite somar o volume importado de outros sistemas ao valor dos pedidos locais sem reconciliação.
