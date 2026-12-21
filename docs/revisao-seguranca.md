# Revisão de segurança · 0.4.0

Em 21 de dezembro de 2026, dois revisores avaliaram o código em separado. A primeira revisão examinou o histórico, a aplicação Node, a fila e a separação de empresas. A segunda examinou o pacote público e a execução do SQLite no navegador. Esta revisão cobre o piloto de portfólio e não constitui uma certificação.

## Medidas verificadas

| Risco                                     | Tratamento                                                                                                                                           | Evidência                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Confundir uma filial com a matriz         | O identificador reservado `default` é recusado no cadastro e no provisionamento. A matriz usa a ausência do atributo.                                | [Testes de plataforma](../tests/platform.test.ts)     |
| Expor a localização física pelo Comercial | A consulta de produtos limita os campos a código, descrição, preço, saldo, reserva e identificador.                                                  | [Consulta](../server/sales.ts)                        |
| Executar duas vezes ou por outra conta    | Propostas expiram em cinco minutos. A fila verifica identidade e papel e reúne documento, auditoria e avanço na mesma transação.                     | [Fila e retomada](../tests/jobs.test.ts)              |
| Adiantar a expedição após recusa fiscal   | Os serviços compartilham a proteção do percurso e as verificações de versão.                                                                         | [Guardas de domínio](../tests/scenario-guard.test.ts) |
| Expor a instalação local pela internet    | O Pages recebe apenas o pacote estático. O navegador usa uma base nova por sessão, não consulta serviços de loopback e não oferece envio ao Connect. | [Teste da publicação](../tests/showcase.mjs)          |
| Incluir arquivos privados na distribuição | A compilação verifica os tipos de arquivo permitidos. Configurações locais de nuvem, bancos SQLite, adaptadores e cópias ficam fora do Git.          | [Empacotamento](../scripts/showcase.mjs)              |

A primeira bateria independente passou em 34 testes. A análise por padrões em 315 versões de arquivos textuais dos três commits iniciais não encontrou chaves ou caminhos pessoais nos padrões pesquisados. A conferência do site cobriu os 30 arquivos da publicação. A análise `npm audit --omit=dev` não indicou vulnerabilidades conhecidas nas dependências de execução no momento da consulta.

## Demonstração pública

A [demonstração na Cloudflare](https://edy-suite.pages.dev/) usa SQL.js em WebAssembly e inicia dados de exemplo na aba. Outra aba aberta diretamente no endereço começa com uma base independente. Uma aba duplicada pelo navegador pode começar com a cópia do estado de origem. A execução em segundo plano depende do navegador e pode ser pausada pelo sistema. O botão **Reiniciar simulação** permite começar de novo.

A política de conteúdo limita origens à própria aplicação e autoriza a execução do WebAssembly. A publicação respondeu por HTTPS com bloqueio de enquadramento e diretiva de origem para conexões. O teste no endereço público percorreu os dez painéis, recuperou uma venda ao recarregar a aba, manteve a recusa até a correção, verificou R$ 1.500,00 recebidos, reiniciou a base e não detectou chamadas para outra origem nem para a API local.

A versão web é uma simulação individual. Não introduza dados reais, credenciais ou XML de produção. A pessoa que controla o navegador também controla o conteúdo da própria simulação. A instalação Node com identidade, empresas, cópias e modelo local é separada.

## Limites

A validação de OIDC usou um emissor simulado. Faltam validação com provedor corporativo, restauração externa em ambiente do operador, revisão de minimização da Central por organização e auditoria manual de acessibilidade. Não houve acesso a infraestrutura da TOTVS ou transmissão fiscal. Os testes não garantem ausência de falhas. Veja [controles e escopo](seguranca.md).
