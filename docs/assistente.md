# Assistente de operações

Abra o assistente pelo botão no topo ou pressione **Ctrl K**. O número ao lado do botão indica quantas ações estão em andamento. Para consultar os resultados, abra **Execuções**. Escolha o registro para voltar à área que o originou.

Na [versão para navegador](https://edy-suite.pages.dev/), mantenha a aba aberta para trabalhar em segundo plano. Na instalação Node, a fila continua mesmo se fechar a aba.

## Um pedido enquanto você trabalha

1. Na simulação, peça **Executar venda completa com atraso**. Confira cliente, quantidade e valor e selecione **Confirmar e executar**.
2. Feche a janela. Abra Intelligence, pesquise outro pedido ou registre uma tarefa. A execução continua no servidor.
3. Em **Execuções**, abra o percurso. Confira as quatro unidades, a ocorrência no transporte, o encerramento do chamado e os R$ 1.500,00 recebidos.
4. Experimente **Executar venda completa com divergência**. A conferência da nota interrompe a expedição. Abra o percurso, leia o registro de recusa e decida se deve corrigir. A entrega e a baixa aguardam a autorização.

![Proposta para confirmar](images/confirm.png)

## Exemplos para adaptar

Cada linha é um pedido independente. A situação dos registros muda com o uso. Confira os códigos e os dados da sua empresa antes de confirmar.

| Área              | Experimente                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Central           | Abrir este pedido · Buscar tarefas sobre fatura · Criar tarefa em Fiscal: conferir fatura · Concluir tarefa 2                                                |
| Pedidos           | Pedidos do cliente Horizonte · Criar pedido: Loja Sul, Recife, 2 COL-100 · Cancelar pedido 2                                                                 |
| Pedidos agrupados | Criar pedido agrupado: Loja Sul, Recife, 2 COL-100, 1 LEI-200 · Devolver 1 do PV-00011: embalagem avariada                                                   |
| Warehouse         | Saldo do COL-100 · Receber 5 COL-100: reposição semanal · Reservar PV-00001 · Liberar reserva PV-00005 · Separar PV-00001                                    |
| Produtos          | Cadastrar produto: LEI-451; Leitor óptico; B-02; 178,50; 12                                                                                                  |
| Protheus Lab      | Mapear PV-00001 empresa 01 filial 01 cliente C001 loja 01 produto P100 · Simular PV-00001 no Protheus                                                        |
| Fiscal            | Importar XML · Vincular NF-e 4102 ao PV-00003 · Encaminhar NF-e 4102: divergência de quantidade · Conferir NF-e 4103                                         |
| Logística         | Despachar PV-00001 via Expresso, rastreio BR-82, prazo 2 dias · Registrar ocorrência PV-00001: atraso na rota · Confirmar entrega PV-00001: recebido por Ana |
| Intelligence      | Exportar relatório de 7 dias · Importar Enterprise · Importar Help Desk                                                                                      |
| Monitoramento     | Como está a fila de envios? · Abrir monitoramento                                                                                                            |
| Ecossistema       | Importar CRM · Iniciar percurso com atraso · Avançar percurso 1 · Como está o chamado HD-00001?                                                              |

## Como o assistente decide

- Use o perfil autenticado, a empresa da sessão e o número do pedido indicado. Só use a seleção da tela em referências como “este pedido”. Não adivinhe um identificador ausente.
- Mostre fatos da aplicação e o destino disponível para o perfil. Se não houver dados, informe a ausência. Se faltar um campo, peça o dado ou ofereça o formulário apropriado.
- Separe consulta, proposta e execução. O catálogo aceita 19 operações locais. Uma ação só entra na fila quando o operador confirma o resumo. Na venda completa, uma única confirmação cobre as etapas descritas da simulação.
- Interrompa em caso de conflito de versão, falta de saldo ou recusa. Consulte o histórico antes de uma nova tentativa. Interromper preserva as etapas já gravadas.

Essas regras são implementadas no [catálogo de comandos](../server/operator.ts), na [fila](../server/jobs.ts) e nos serviços de domínio. O [classificador local opcional](modelo.md) encaminha perguntas sobre nove áreas. Apenas comandos reconhecidos podem originar propostas. O modelo não recebe credenciais nem escolhe parâmetros de escrita. A interpretação de texto livre é limitada, especialmente para frases que misturam operações.

Para anexos, o operador escolhe o arquivo e revisa a importação no painel. O envio ao Connect local é manual na tela de pedidos. Integrações externas, autorizações fiscais reais e pagamentos bancários estão fora do escopo. O percurso simula os efeitos internos.

## Controle e recuperação

O servidor guarda o resumo e os parâmetros da proposta por cinco minutos. A confirmação aceita apenas o identificador da proposta. Perfil, empresa, limite de cinco execuções simultâneas por conta e versão aplicável são conferidos. O mesmo identificador não repete a operação. Preparar e confirmar outra proposta representa uma nova decisão.

A fila é persistente no SQLite de cada empresa. Cada etapa grava o resultado e o avanço da fila na mesma transação. Com o servidor em execução, fechar a janela ou sair da sessão não cancela a decisão. A retomada após reinício verifica a identidade e o perfil. O prazo máximo de execução é de 15 minutos desde a proposta. Este piloto usa uma instância da aplicação.

A aba exibe as 20 execuções mais recentes, priorizando as pendentes. Os parâmetros são removidos ao concluir e o resumo pode conter nomes ou justificativas. A limpeza automática descarta resumos encerrados após 30 dias e rascunhos vencidos a cada cinco minutos e na inicialização. Os documentos, a auditoria e cópias anteriores seguem seus próprios ciclos. Na demonstração aberta todos compartilham a mesma conta.

![Execução concluída](images/jobs.png)
