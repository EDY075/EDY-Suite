# Uma venda pelo ecossistema EDY

A Horizonte Distribuição, de São Paulo, aceitou a proposta de quatro coletores. O percurso mostra quais equipes precisam agir, como a reserva muda o saldo e em qual momento o dinheiro entra no caixa.

## Experimentar

Na [área Ecossistema](http://127.0.0.1:3410/#scenario), escolha uma das três situações e use **Iniciar venda**. Avance por ação ou escolha **Executar automático**. Cada etapa concluída deixa uma referência no histórico do pedido. A execução cria registros persistentes no ambiente de simulação.

| Situação              | O que conferir                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Venda sem imprevistos | Partindo do estoque inicial, a reserva mantém 92 coletores no armazém e deixa 88 livres. O despacho reduz o estoque físico para 88. A entrega encerra o chamado. A última ação registra R$ 1.500 recebidos.                                       |
| Recusa da nota fiscal | A primeira proposta de nota traz cinco unidades para um pedido de quatro. A conferência segura a carga. A tentativa rejeitada fica no histórico, sem criar nota ou conta a receber. A correção reaproveita o número da nota e libera a expedição. |
| Atraso na entrega     | A transportadora registra a ocorrência. A Central cria uma tarefa. O Help Desk reutiliza essa tarefa para acompanhar o chamado até o comprovante de entrega.                                                                                      |

Cada nova venda recebe um número próprio. Procure a referência PV nas áreas operacionais. Se o saldo livre for insuficiente, registre a entrada do produto COL-100 no Warehouse e tente novamente. A simulação não repõe estoque automaticamente.

## Como o pedido circula

| Etapa                  | Registro e efeito                                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CRM e Enterprise       | A proposta aceita passa pelo importador de clientes. Vendas cria o pedido com quantidade e preço unitário. O Intelligence já pode incluir essa venda no total do período.         |
| Connect e Protheus Lab | Um recibo de envio local identifica o pedido. O laboratório consulta os vínculos da empresa 01 e filial 01, prepara os campos de cliente, loja, produto e valor e grava o recibo. |
| Flow                   | A decisão de aprovação verifica o valor do recibo em relação à proposta. A liberação fica registrada no histórico.                                                                |
| Warehouse              | Reserva e separação atualizam as versões do produto e do pedido. O estoque físico diminui no despacho.                                                                            |
| Fiscal                 | O sistema gera um XML interno e confere o documento pelo mesmo módulo de importação da Suite. A conferência válida registra a nota e abre o valor a receber.                      |
| Logística e Help Desk  | A expedição registra código de rastreio e prazo de dois dias. A atualização do transporte alimenta o chamado. A entrega registra comprovante e encerra o atendimento.             |
| Caixa                  | O recebimento confere o valor pendente e a entrega, grava uma referência única e conserva a posição de estoque daquele instante.                                                  |

O pedido, o recibo do Lab, a reserva, a nota conferida, o transporte e as tarefas usam os módulos locais da Suite. As respostas de Connect, aprovação, autorização fiscal, transportadora, atendimento e pagamento são simulações de funcionamento. O percurso não aciona serviços externos nem a fila de envios ao Connect independente. O documento interno é sem valor fiscal. O Help Desk e a conta a receber desta venda são registros do percurso, separados das importações agregadas de outros produtos.

## API e consistência

O acesso ao percurso é exclusivo de administração em `demo` ou `sandbox`. O ambiente privado recusa leitura e escrita. A API escolhe a empresa autenticada e mantém a transação e a chave de idempotência comuns aos outros módulos.

| Operação                     | Dados e resultado                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /api/scenario/overview` | Último percurso e lista dos 20 mais recentes. Use `?id=1` para ler um percurso específico.                              |
| `POST /api/scenario/start`   | Envie `{"variant":"standard"}`, `{"variant":"retry"}` ou `{"variant":"delay"}`. A resposta já contém a proposta aceita. |
| `POST /api/scenario/advance` | Envie `{"id":1,"version":1}` com a versão devolvida pelo comando anterior. O servidor determina qual etapa executar.    |

Use uma nova `Idempotency-Key` por decisão e repita a mesma chave e o mesmo corpo para recuperar a resposta de uma requisição interrompida. Após uma recusa fiscal, a ação de corrigir é uma nova decisão. O campo `next` continua em `fiscal`, o evento indica `failed` e a versão avança. Ao final, `next` vale `null`.

O servidor reserva o pedido para as transições do percurso ativo. Uma ação paralela em outro painel recebe HTTP 409. O envio externo desse pedido permanece bloqueado após o fechamento. Se faltar saldo, registre uma entrada de COL-100 no Warehouse e retome a reserva.

A reprodução automática da tela pausa ao abrir um diálogo ou ocultar a aba. Para trabalhar em outro painel durante a simulação, use a [execução em segundo plano](assistente.md). Em Monitoramento, a aba **Percursos** dá acesso ao histórico recente. O Intelligence reúne o total de recebimentos e os chamados vinculados.

![Venda encerrada com o recibo](images/paid.png)

Os percursos ativos mostram o saldo corrente do produto na empresa. No encerramento, o recibo de caixa conserva em `payload.snapshot` o instante `at` em milissegundos e os saldos `stock`, `available` e `reserved`. Assim, vendas posteriores não alteram a leitura histórica de um percurso concluído.

Execute `node --test tests/scenario.test.ts` para verificar as três situações, os limites de acesso, a repetição dos comandos, o efeito de edições manuais, a reposição e o histórico.
