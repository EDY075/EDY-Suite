# Assistente da Suite 1.0

Abra a lupa. Os [comandos da operação](assistente.md) continuam disponíveis. A nova versão combina consultas ao banco, recuperação de guias com referência, memória curta de um pedido e propostas executadas pela fila da Suite. A demonstração usa dados de exemplo.

## Conferir o turno

1. Peça **Relatório de riscos**. Com o perfil administrador e a base inicial, procure o atraso de PV-00010, a ocorrência da entrega e as diferenças de valor nos pedidos PV-00007 e PV-00010.
2. Escolha **Abrir tarefas do relatório de riscos**. A proposta mostra os itens que geram tarefas. Revise os valores e confirme. O limite é de cinco tarefas por lote.
3. Acompanhe em **Execuções** e escolha **Ver tarefas**. As tarefas de revisão de prazo e conciliação de valor são específicas do diagnóstico. A Central também mantém os avisos originais de ocorrência e de nota divergente.
4. Repita a consulta. A mesma situação já tratada pelo diagnóstico não gera outra tarefa. Se a versão do registro mudar, faça uma nova análise. Um problema já corrigido não exige ação.
5. Para verificar falta de estoque, cadastre em Pedidos uma venda de 100 coletores com o estoque inicial e mantenha o pedido confirmado. A demanda ainda sem reserva supera o disponível. Consulte o relatório novamente.

A [análise](../server/analysis.ts) verifica conforme o perfil:

| Área          | Condição                                                    | Ação proposta                                                |
| ------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| Logística     | Remessa em trânsito com prazo vencido                       | Revisar a entrega e a ocorrência mais recente, quando houver |
| Warehouse     | Demanda confirmada acima do saldo sem reservas              | Repor o produto                                              |
| Fiscal        | Nota divergente ou escalada com valor diferente do pedido   | Conciliar os valores                                         |
| Administração | Valor do recebível do percurso diferente do valor do pedido | Conferir o recebível na Central                              |

O valor da venda atrasada indica o montante associado ao pedido. A estimativa não mede prejuízo, inadimplência ou perda de receita. O texto da ocorrência é exibido como dado. Não altera comandos. A quantidade por lote é limitada e os itens pendentes têm prioridade. Uma conta de leitura pode consultar as áreas permitidas, sem confirmar ou preparar alterações.

A [fila](../server/jobs.ts) guarda a proposta por cinco minutos, vincula a execução à conta e ao perfil e confere a empresa antes de executar. O diagnóstico é recalculado na transação. Se o lote divergir, nenhuma tarefa desse lote é gravada. A origem única protege contra repetição e cada tarefa recebe uma entrada na auditoria. A abertura de tarefas não altera dinheiro, estoque, nota ou compromisso de entrega. Na versão estática, mantenha a aba aberta durante a execução.

## Consultar o manual e retomar um pedido

Experimente **Como conferir SC5 e SC6 no inspetor?**, **Como reservar no estoque?** ou **Como reprocessar uma mensagem EAI?**. O [índice de conhecimento](../server/knowledge.ts) seleciona, por palavras em comum, um trecho editorial da documentação que o perfil possa consultar. A resposta cita o arquivo e oferece a área correspondente. Os trechos são mantidos com o código. Ao atualizar os guias, revise o índice e a avaliação.

Essa é uma recuperação lexical com respostas extrativas e orientações preparadas. O texto não é gerado por uma LLM. O [classificador Qwen opcional](modelo.md) continua atendendo consultas livres no servidor local quando o roteamento precisa dele. Ele não escolhe permissões nem executa comandos.

- **Lembrar PV-00002** guarda só o número do pedido por até 15 minutos na memória do processo ou da aba, separado por conta, perfil e empresa.
- **Retomar pedido** consulta novamente o registro. O contexto lembrado não preenche ações de escrita.
- **Esquecer contexto** remove a referência. Uma reinicialização também a remove.

## Servidor MCP local

Com as dependências da raiz instaladas e Node 24, configure o cliente para executar `node scripts/mcp.ts` no diretório da Suite. A comunicação usa [stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) e o subconjunto de [ferramentas MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) correspondente à versão 2025-11-25. O cliente inicializa a sessão e lista as ferramentas antes das consultas.

| Ferramenta | Argumentos de exemplo                |
| ---------- | ------------------------------------ |
| guia       | `{"texto":"Como reservar estoque?"}` |
| pedido     | `{"numero":1}`                       |
| riscos     | `{}`                                 |

O [servidor](../scripts/mcp.ts) abre uma simulação própria em memória sob o perfil de leitura. Não lê o banco da instalação ou a aba aberta. Não existe ferramenta de escrita, troca de identidade, caminho de arquivo ou consulta SQL livre. Para atuar na operação, use a interface autenticada e o fluxo de confirmação.

## Evidências

```sh
node --test tests/assistant-v1.test.ts tests/jobs.test.ts tests/operator.test.ts
```

Os [testes da candidata](../tests/assistant-v1.test.ts) conferem a área e a presença da fonte em 14 perguntas dirigidas, três consultas sem guia disponível, separação de memória, confirmação, nova verificação dos dados, visibilidade e conclusão das tarefas, auditoria e chamadas MCP em subprocesso. O conjunto é de regressão, sem estimativa de precisão em mensagens inéditas ou de qualidade de um modelo treinado. A validação do cliente MCP final e da usabilidade em dispositivos físicos permanece independente.

### Diagnóstico da fila EAI

Na lupa, os perfis de administração e laboratório podem pedir Diagnóstico da fila EAI. A consulta reúne contagens por situação e indica até cinco referências, com prioridade para confirmações perdidas. A consulta não grava nem reenvia mensagens. Consulte a fila em Flow e EAI antes de executar uma recuperação.
