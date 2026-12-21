# Conciliação de eventos da EDY Suite

O operador pode conferir se uma compra aprovada ou uma venda aceita sobrevive à indisponibilidade da fila. O laboratório usa um ambiente Docker independente, com dados sintéticos. Reserve uma instalação do laboratório para uma única empresa de origem. O cliente técnico é compartilhado pelo ambiente local e a chave externa identifica empresa, filial e documento. Empresas de origem distintas podem repetir esses três valores. O site público permanece isolado. Para enviar um evento, o operador exporta um arquivo da fila EAI e escolhe esse arquivo no terminal. O recibo do serviço não altera o estado da simulação no navegador.

## Executar

Instale as dependências da raiz com Node.js 24 e npm. Inicie o Docker com contêineres Linux e Compose. Reserve as portas locais 3461 a 3463. Na raiz do repositório execute, uma etapa de cada vez, sem outros emissores durante a medição.

```sh
npm ci
node --test tests/infra-v1.test.mjs
node infra/v1/run.mjs up
node infra/v1/run.mjs verify
node infra/v1/run.mjs status
```

O primeiro início baixa imagens e dependências. O [preparo](../infra/v1/prepare.mjs) cria segredos aleatórios locais, valida o Compose e usa o Terraform para gerar o painel do Grafana. Pode-se rodar apenas essa etapa com `node infra/v1/run.mjs provision`. O Terraform executa sem rede, com o recurso integrado `terraform_data` e estado em `infra/v1/.cache/terraform`. Ele mantém a definição dos seis indicadores. O Docker Compose administra os serviços.

Abra o [painel de conciliação](http://127.0.0.1:3463/d/edy-events) com o usuário local `admin`. A senha aleatória está em `infra/v1/.cache/grafana`. Preserve a pasta privada `infra/v1/.cache` enquanto usar estes volumes. Essa pasta contém chaves de acesso necessárias ao reinício. Não a compartilhe nem a inclua em pacotes ou registros de diagnóstico.

## Enviar um documento

Na área de integração da Suite abra **Fila de integração**, escolha **JSON** e salve um evento de teste. Substitua o caminho do exemplo pelo do arquivo exportado.

```sh
node infra/v1/run.mjs send ./01-01-PV-00001.json
```

O [cliente](../infra/v1/client.mjs) obtém uma credencial de serviço no Keycloak, envia o corpo abaixo a `POST /events` e consulta `GET /receipts?company=01&branch=01&key=PV-00001` até a confirmação. O cliente confere identificador, tipo e valor. Corpo máximo de 2 KiB. Não inclua identificação de clientes ou fornecedores.

```json
{
  "version": 1,
  "company": "01",
  "branch": "01",
  "key": "PV-00001",
  "kind": "sale",
  "cents": 150000
}
```

A combinação de empresa, filial e chave identifica o evento. O valor é inteiro positivo em centavos. São aceitos os tipos `sale` e `purchase`. Um reenvio idêntico devolve o mesmo identificador com HTTP 202 e `duplicate: true`. Trocar o valor ou tipo com a mesma chave dá 409. O recibo inicia como `pending` e passa a `confirmed` após a gravação do consumidor. O número interno pode ter lacunas por causa das inserções concorrentes.

## Diagnóstico e limites

| Componente                                                                                 | Responsabilidade no ensaio                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [PostgreSQL](../infra/v1/schema.sql)                                                       | Persiste o evento e a intenção de entrega na mesma linha. Índice único por empresa, filial e chave. O serviço usa uma conta restrita.                                                                            |
| [RabbitMQ e consumidor](../infra/v1/service/main.mjs)                                      | Transporta apenas o identificador. Despacha lotes de até 64 registros, confirma publicação e repete pendências após cinco segundos. Uma confirmação condicional em SQL evita dois efeitos se a mensagem voltar.  |
| Redis                                                                                      | Mantém somente recibos confirmados por 60 segundos, com chave por processo, empresa, filial e documento. Sem cache, a leitura consulta o banco.                                                                  |
| Keycloak                                                                                   | Emite tokens de três minutos para o cliente confidencial de serviço. Validação de assinatura, emissor, audiência, aplicação, tipo e validade antes da operação.                                                  |
| [OpenTelemetry](../infra/v1/service/telemetry.mjs) e [coletor](../infra/v1/collector.yaml) | Registra contadores, pendências, histograma HTTP e spans sem credenciais ou conteúdo de eventos. O coletor informa lotes de spans no log, sem armazenamento distribuído de rastros.                              |
| [Prometheus](../infra/v1/prometheus.yaml) e [Grafana](../infra/v1/provision/main.tf)       | Coleta a cada quatro segundos. Painel de aceites, confirmações, reenvios, conflitos, pendências e latência HTTP p95. Os contadores reiniciam com o serviço. Os totais persistentes são consultados com `status`. |

A [saúde local](http://127.0.0.1:3461/health) depende do PostgreSQL e da conexão com RabbitMQ. O status 503 indica degradação. O banco pode continuar recebendo pedidos enquanto falta a fila. A consulta autenticada `GET /summary` informa aceites, confirmações, pendências, tentativas e conexão com a fila e o cache.

O [Compose](../infra/v1/compose.yaml) publica em loopback apenas a ponte, o emissor de identidade e o Grafana. O Keycloak está em modo de desenvolvimento. A conta de máquina vê todas as empresas de teste deste ambiente. O login corporativo de operadores da Suite é tratado [separadamente](identity.md). Use somente dados sintéticos em máquina privada. Não use túnel nem exponha os serviços na rede. A confirmação mede o processamento pelo consumidor do laboratório. Não comprova entrega ao Protheus ou ao Fluig.

## Contratos, interrupção e recuperação

```sh
npm --prefix infra/pact ci --ignore-scripts
npm --prefix infra/pact test
node infra/v1/run.mjs failure
node infra/v1/run.mjs load
node infra/v1/run.mjs restore
node infra/v1/run.mjs stop
```

- O [consumidor Pact](../infra/pact/consumer.mjs) usa o mesmo cliente do comando `send` e uma [compra criada no EAI](../infra/pact/fixture.mjs) em SQLite temporário, aprovada por gestão e financeiro. O [verificador](../infra/pact/provider.mjs) usa o provedor Docker real. Testa o reenvio, a consulta e a divergência de um centavo. A credencial do Keycloak é inserida no momento da verificação. O contrato V3 gerado por Pact JS 17.1.5 fica em `infra/pact/.cache/contracts`, sem publicação. Para isolar o consumidor, use `npm --prefix infra/pact run consumer`.
- `failure` interrompe só o RabbitMQ do projeto `edy-v1`, envia duas vezes a mesma venda, confere a pendência e reinicia o serviço. O recibo deve manter o identificador.
- [O teste k6](../infra/v1/bench.js) usa cinco usuários virtuais. A cada uma das cem iterações envia uma venda e repete o envio. O limite do ensaio é p95 abaixo de 1 s no aceite, sem erro HTTP ou verificação inválida. A execução compara os totais de antes e depois e aguarda a fila zerar.
- [A restauração](../infra/v1/restore.sh) requer a fila sem gravações concorrentes. O script cria um dump PostgreSQL, restaura em um novo banco temporário e compara todas as linhas ordenadas byte a byte. Só a cópia temporária é removida. Não testa recuperação de toda a máquina nem dos outros serviços.
- `stop` encerra apenas os serviços deste ambiente opcional e preserva os volumes. Para voltar, use `up`. A versão principal da Suite continua independente deles.

## Evidência local de 21 de dezembro de 2026

A execução em Docker Desktop Linux com Node 24.21.0 e Compose 5.6.0 iniciou os oito serviços. Terraform 1.14.7 passou em formatação, validação e aplicação. O ensaio leu os seis indicadores pelo Grafana. Duas provas unitárias do envelope e as três interações Pact passaram. O verificador Pact emitiu aviso de depreciação de `util._extend`. O instalador do coletor Node sinalizou uma dependência transitiva descontinuada de `sdk-trace-base`. As auditorias npm dos pacotes isolados não apontaram vulnerabilidades conhecidas na execução.

Doze envios concorrentes da mesma chave resultaram em uma inclusão. A divergência de valor recebeu 409, a tentativa sem credencial recebeu 401 e a troca de filial não retornou outro recibo. A interrupção real da fila manteve o recibo pendente até a retomada.

Na última execução do k6 1.6.1, as 200 verificações passaram. Houve 201 requisições incluindo a autenticação, nenhuma falha HTTP e 100 novas confirmações. O p95 do aceite foi de 10,68 ms no ambiente local. Esse ensaio curto não mede latência até o recibo nem demonstra capacidade sustentada em produção. A restauração comparou 312 eventos acumulados nos testes. O estado final foi de 312 confirmações e zero pendências. Os oito serviços foram parados ao concluir.
