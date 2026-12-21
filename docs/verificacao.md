# Verificação da entrega local

## Operação em ambiente de simulação

O teste em [Playwright](../tests/ui.mjs) abre uma instância isolada por execução. A aplicação real cria e consulta registros no SQLite. Não há gravação nos serviços do usuário. A matriz cobre 22 estados em 29 configurações, com larguras de 320 a 3840 pixels, orientação horizontal e vertical, escala de fonte de 200% e larguras adjacentes aos pontos de mudança da interface.

| Verificação               | Resultado observado                                                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tipagem e produção        | TypeScript estrito e Vite concluídos. Entrada de JavaScript de aproximadamente 83 KB comprimidos por gzip, com módulos carregados sob demanda                                                   |
| Domínio e integração      | 65 testes passaram, incluindo saldo, permissões, arquivo fiscal, versão antiga, repetição, simulação e tarefas                                                                                  |
| Fluxo no navegador        | Seleção de pedido na Central, simulação, nota, reserva, separação, despacho, consulta e criação de tarefa. Importação de empresas, criação de pedido, dois resumos e exportação CSV             |
| Layout                    | 638 combinações. Nenhum transbordamento nos elementos monitorados                                                                                                                               |
| Acessibilidade automática | Nenhuma violação nos critérios WCAG A e AA configurados no axe para os 22 estados de referência. Leitor de tela, zoom real do navegador e auditoria manual integral ainda precisam de validação |
| Atalhos                   | CRM, Enterprise e Help Desk abriram os importadores correspondentes. O retorno preservou o pedido selecionado                                                                                   |
| Instalação autenticada    | Sete perfis responderam com suas chaves individuais. Sem chave, a API devolveu 401. A interface do visualizador omitiu a criação de pedido                                                      |
| Serviço de IA             | A API com o modelo carregou a primeira consulta em 5.792 ms, e as seguintes em 41 e 50 ms. Três casos de operação foram conferidos, sem pretensão estatística                                   |
| Cópias                    | Bases de demonstração e sandbox passaram na verificação de integridade. Uma cópia do sandbox foi aberta com 12 pedidos em ambiente isolado                                                      |
| Dependências de execução  | A consulta local com npm audit não reportou vulnerabilidades conhecidas na data do teste. A revisão dedicada de segurança continua planejada                                                    |

## Direção visual

Os dois temas usam Inter para leitura e Manrope para títulos. Argila combina papel cru e terracota. Carvão usa grafite quente e cobre. A barra lateral organiza a operação e os aplicativos. O trilho do pedido combina ícone, etapa e texto para comunicar o estado. A seleção filtra a área de destino. No celular, dados de clientes e notas fiscais passam para linhas rotuladas, mantendo as ações junto ao documento.

| Central no celular                           | Conferência no celular                              |
| -------------------------------------------- | --------------------------------------------------- |
| ![Percurso do pedido](images/hub-mobile.png) | ![Lista de notas e ações](images/fiscal-mobile.png) |

![Tema claro](images/light.png)

## Evidências adicionais

- [Mapa no tema Carvão](images/map.png)
- [Venda encerrada no celular](images/paid-mobile.png)
- [Confirmação de execução no celular](images/confirm-mobile.png)

- [Monitoramento administrativo](images/ops-ok.png)
- [Pedidos agrupados](images/group-ok.png)
- [Devolução de mercadoria](images/return-ok.png)
- [Simulação do pedido](images/lab-ok.png)
- [Reserva no Warehouse](images/wms-ok.png)
- [Nota conferida](images/fiscal-ok.png)
- [Despacho na Logística](images/tms-ok.png)
- [Método de medição e carga local](validacao-api.md)
- [Classificação por área e detalhes do treino](modelo.md)

O comando `npm run ui` grava as capturas e o relatório em `.cache/ui`. O teste adicional `npm run access` confirma a navegação dos sete perfis, atalhos de teclado, entrada com segundo fator, troca de conta entre abas, saída e o menu no celular em uma instância autenticada temporária. A rotina automatizada executa os fluxos e a matriz novamente. As imagens desta página são referências da versão verificada, com dados fictícios e datas relativas à primeira execução.
