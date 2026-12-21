# EDY Suite

Coordenação assume shared.ts, esquema comum de pedidos e produtos, API e sessão, shell e CSS base, Central, BI, conectores, infraestrutura, testes integrados e documentação. ECC Lab assume somente arquivos lab, ECC logística assume wms e tms e ECC Fiscal assume fiscal. Todos usam contrato comum. Revisão em contexto separado após a integração. Nenhum projeto vizinho será modificado.
Após confirmação de escopo, coordenação assume também sales com ponte CSV, suporte, integração Enterprise, apresentação cinematográfica e validação local. Área lab é Protheus Lab, fiscal é conferência documental de NF-e.

A revisão independente encontrou a possibilidade de resultados de outro cliente, tarefas de administração na fila geral, armazenamento da prévia fiscal, transição fiscal sem tarefa e perda do filtro por pedido. Foram corrigidos os filtros, as permissões, o armazenamento e os atalhos. Os testes de regressão estão em tests/suite.test.ts, tests/ui.mjs e tests/access.mjs.
