# Segurança e operação do piloto

## Três ambientes

A demonstração local em 3410 é aberta e usa dados fictícios. Conecte somente os serviços de demonstração nessa máquina. O sandbox em 3411 exige credenciais e mantém dados fictícios próprios. A instalação privada começa vazia e possui configurações separadas para [identidade](identity.md), [HTTPS e recuperação](recovery.md). Nenhum desses ambientes deve compartilhar o mesmo volume.

## Fronteiras e verificações

| Risco                                                                               | Controle na Suite                                                                                                                                         | Evidência local                                                                                  |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Consultar a venda de outra empresa                                                  | O servidor escolhe o arquivo pelo usuário autenticado. O parâmetro de empresa do Lab é apenas um mapeamento local de destino.                             | [Duas empresas, mesmo número de venda, tarefas, assistente e eventos](../tests/platform.test.ts) |
| Reutilizar uma credencial temporária ou abrir uma sessão federada sem segundo fator | Consumo único de TOTP registrado no banco principal. OIDC confere identidade, estado, nonce e evidência do segundo fator.                                 | [Provedor simulado e credenciais descartáveis](../tests/identity.test.ts)                        |
| Trocar de conta e operar pela aba antiga                                            | A UI sinaliza troca de sessão sem gravar credenciais no armazenamento do navegador. O cabeçalho X-EDY-Actor vincula cada operação da UI à conta esperada. | [Entrada, MFA, saída e troca de perfil em duas abas](../tests/access.mjs)                        |
| Comando repetido e saldo indevido                                                   | Transação local, versão por documento e chave de idempotência por ator. Devoluções limitadas à quantidade entregue ainda disponível.                      | [Repetição da operação e conferência de saldos](../tests/batches.test.ts)                        |
| Expor a trilha de outra empresa                                                     | Uma fila administrativa por empresa. Eventos sem identidade confirmada ficam fora das tabelas das empresas.                                               | [Isolamento e perfis](../tests/platform.test.ts)                                                 |
| Trocar arquivos entre instalações ou recuperar apenas parte de um lote              | Perfil, identificação de empresa, inventário de bases e versão conferidos. A recuperação usa um diretório novo.                                           | [Ensaio de restauração](../tests/recovery.test.ts)                                               |

A Central oferece o resumo dos pedidos da empresa para todos os perfis dela, inclusive nome comercial, produto e cidade. Priorize dados fictícios até validar a necessidade de acesso por função. O modelo local sugere uma área e a API aplica as permissões antes de ler os dados. O [assistente](assistente.md) exige confirmação para executar as ações do catálogo, inclusive devolução e despacho. O envio externo continua fora da fila. Consulte os [testes de isolamento, retomada e concorrência](../tests/jobs.test.ts).

## Atualizar uma instalação

1. Interrompa novas operações. Preserve a imagem anterior, a configuração e uma cópia verificada do perfil correto. Registre o número de pedidos, o estoque e os compromissos pendentes.
2. Inicie a nova versão sobre uma cópia isolada. A matriz legada precisa ter o mesmo perfil. A atualização registra a empresa e a versão 2 do esquema. O agrupamento de exemplo usa parcelas existentes nas bases fictícias elegíveis. A instalação privada não recebe pedidos de exemplo.
3. A conta sem `tenant` usa a matriz. Uma nova empresa, como `sul`, usa `suite-sul.db` ao lado de `suite.db`. O identificador do usuário é único na instalação. Confira a grafia dos identificadores antes de criar uma empresa. Quando um arquivo registrado falta, restaure o lote. Remover um usuário não apaga seus dados.
4. Confira a sessão, o acesso de leitura, as filas, o estoque, as tarefas e o [percurso](validacao-api.md). Após a troca, faça uma segunda cópia. Mantenha os segredos e a chave do cofre em custódia separada.
5. Para reverter, interrompa a escrita, retenha a base atual e use a imagem e o backup da versão anterior em outro diretório. Reconcilie decisões posteriores à cópia, envios já aceitos e os contadores de MFA antes de reabrir. A restauração perde as sessões em memória.

## Monitoramento

O perfil administrativo acessa **Monitoramento** e `GET /metrics` para a empresa ativa. O painel apresenta pendências, tarefas, prazos vencidos e inconsistências entre estoque reservado e pedidos. O aceite pelo Connect registra a execução recebida. A confirmação no ERP de destino exige consulta independente. O reenvio manual se restringe à demonstração local e reutiliza a chave do pedido.

![Painel administrativo da empresa](images/ops-ok.png)

Em ambiente autenticado, a saída padrão recebe eventos estruturados com horário, ID da requisição, área, identificador de conta e empresa quando conhecidos, status e duração. Corpos, perguntas, origens OIDC e chaves ficam fora desses eventos. O armazenamento local de eventos de acesso e falhas mantém até 5 mil entradas por empresa. A tabela de comandos tem histórico próprio. Defina prazos de retenção, acesso e armazenamento externo antes do uso real.

No perfil TLS, o Caddy substitui X-Real-IP pelo endereço do cliente. Apenas o IP fixado em EDY_EDGE_IP recebe confiança para esse cabeçalho. A rede do exemplo é 172.29.186.0/28, com proxy .2 e aplicação .3. Ajuste os três valores em conjunto em caso de conflito. Uma camada adicional de balanceamento requer validação da origem e da política de limites.

## Limites de implantação

A aplicação usa uma instância. O serviço local de login e o proxy foram testados separadamente. Ainda faltam aceite com IdP real, certificado no domínio de destino, coletor de logs externo, destino de backup independente, teste de recuperação nesse destino, validação de metas de carga com disco e revisão das permissões com dados de negócio. O cofre garante consistência por arquivo. Se um processo depender de vários bancos simultaneamente, pause as escritas durante a captura.
