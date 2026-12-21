# Validação da API e do fluxo comercial

Os testes usam dados fictícios e uma nova base SQLite em memória por cenário. O servidor de demonstração em uso continua independente. Execute os comandos na raiz da Suite com Node 24 e dependências locais instaladas.

## Contratos da Suite

`node --test tests/suite.test.ts` executa sete cenários por meio do Fastify. A validação percorre as rotas e os controles de acesso da aplicação.

| Cenário               | Critério observado                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pedido até a entrega  | A reserva mantém o estoque físico. O despacho baixa o saldo e libera a reserva. Uma ocorrência gera tarefa única. A entrega preserva comprovante e histórico e atualiza o BI.    |
| Concorrência          | Duas requisições simultâneas com a mesma chave criam um pedido. Uma segunda reserva com versão antiga recebe HTTP 409. Uma reserva sem saldo não altera o pedido nem o estoque.  |
| Acesso e assistente   | Uma chamada sem credencial recebe HTTP 401. Perfis sem permissão recebem HTTP 403. Consultar o estoque não cria tarefa. O usuário autorizado precisa enviar um comando separado. |
| Empresas              | Um lote CSV inválido não deixa cadastro parcial. A repetição elimina duplicações e o e-mail fica fora do cadastro.                                                               |
| Conferência fiscal    | A prévia não consome a chave de escrita nem aparece na atividade da Central. Um vínculo inconsistente cria uma única tarefa mesmo após nova divergência da nota.                 |
| Consultas de operação | Destino, produto, rastreio, atraso, acentuação no nome e número da NF-e restringem os resultados esperados.                                                                      |
| Busca e fila          | Consultar cliente inexistente retorna lista vazia. Tarefas administrativas ficam restritas ao administrador e aparecem no histórico após conclusão.                              |

O processo usa o roteamento local por regras, sem iniciar inferência. A qualidade do adaptador está descrita em [Modelo](modelo.md). Os testes de concorrência exercitam um processo da Suite.

## Integração HTTP com EDY Connect

`npm run connect` requer uma cópia do projeto EDY-Connect com suas dependências instaladas ao lado da Suite. O script importa o servidor diretamente, inicia uma instância isolada em porta aleatória de loopback e usa configuração de demonstração sem credenciais. A base do Connect também é temporária.

Para o PV-00001, o teste envia duas solicitações simultâneas com a mesma chave e outra com chave diferente. Confere uma execução adicional no fluxo de vendas, o identificador comum, os campos de cliente e pedido, a transformação de R$ 1.500,00 em 150.000 centavos, o estado de sucesso do destino simulado e o bloqueio de cancelamento. O destino ERP é o simulador do Connect. A validação não cobre um ambiente TOTVS.

## Medição reproduzível

`npm run bench` inicia um servidor HTTP em porta aleatória de loopback. Após 12 pedidos de aquecimento, 12 clientes assíncronos executam 12 pedidos cada. A amostra contém 144 pedidos e 864 requisições. Cada ciclo cria, reserva, separa, despacha, entrega e consulta o mesmo pedido na Central. Ao fim, o BI deve registrar mais 144 entregas, 144 unidades a menos e o mesmo total de reservas.

Na versão 0.1, três execuções locais com Node 24.21.0 passaram pelas asserções. Cada percentil mede a latência por requisição, incluindo a leitura da resposta JSON.

| Execução | Requisições/s | p50 em ms | p95 em ms | p99 em ms |
| -------- | ------------: | --------: | --------: | --------: |
| 1        |         1.229 |      9,39 |     14,14 |     15,16 |
| 2        |         1.152 |      9,92 |     15,59 |     17,92 |
| 3        |         1.045 |     10,90 |     17,56 |     20,93 |

Na versão 0.3.0, uma rodada de 864 requisições e 144 pedidos passou com 1.139 requisições por segundo. A mediana foi 10,05 ms, o p95 foi 14,69 ms e o p99 foi 17,76 ms. O teste usou SQLite em memória e não mediu disco, rede pública, inferência nem autenticação federada.

São amostras curtas para acompanhar regressões locais. A medição exclui persistência em disco, autenticação, TLS, rede externa, inferência e integrações. Antes de estimar capacidade em produção, repita a carga no ambiente de destino com volume representativo de dados e duração maior.

## Adaptadores entre repositórios

O comando `npm run bridges` precisa das cópias de EDY-CRM-Public, EDY-HelpDesk e EDY-Enterprise instaladas lado a lado com esta Suite. Requer Chrome, dependências dos contratos de Help Desk já compiladas e a distribuição `release/dist-public` do Enterprise. O teste lê o código local, usa portas aleatórias e cria os arquivos temporários em `.cache/bridges`. Nenhuma base de cliente é aberta.

| Origem         | Teste executado                                                                                                                         | Evidência                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| EDY CRM        | Leitura da lista CAMPOS de ed_store.py e criação de CSV UTF-8 com BOM, nome com vírgula, cidade acentuada e e-mail fictício             | 14 colunas reconhecidas. Apenas nome e cidade chegaram ao cadastro      |
| EDY Help Desk  | Função original createAnalyticsIntegrationExport com dois chamados fictícios em memória, um deles encerrado                             | A importação reconheceu dois chamados e um crítico ativo                |
| EDY Enterprise | Login de demonstração no build público local, navegação até Relatórios, seleção de Vendas e recebíveis e download do CSV pela interface | 18 vendas importadas. Os totais do atendimento permaneceram disponíveis |

O teste dos adaptadores protege o formato dos arquivos. Não há sincronização automática contínua dessas três fontes.
