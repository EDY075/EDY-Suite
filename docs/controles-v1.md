# Operação e segurança da candidata 1.0

Abra **Monitoramento** com um perfil de administração. A área **Control Center** mostra filas, pendências de aprovação, recibos, falhas, consumo do processo, versão e histórico agregado do assistente. A área **Segurança** mostra os controles e permite baixar um resumo sem nomes de usuários nem chaves. Para investigar um documento, use **Atividade** e filtre pela área.

## Como interpretar

- O tempo p95 usa uma janela de até 256 consultas e comandos da empresa no processo atual. A prévia web mede a execução no navegador. Os resultados das duas modalidades não são comparáveis.
- As contagens de sessões incluem cookies web ativos do mesmo escopo. Consultas via token não criam uma sessão. As recusas registradas referem-se a requisições associáveis à empresa. A autenticação recusada antes de identificar um usuário fica fora desse indicador.
- O painel lê a data do arquivo de backup compatível somente quando está visível ao servidor local de uma empresa. No Docker o backup é transmitido ao host. Em ambos os casos o aceite de recuperação exige um ensaio de restauração.
- As integrações opcionais usam um painel separado no Grafana. O recibo da fila local do portal indica a confirmação do simulador. O operador consulta o serviço de laboratório separadamente. Confira [arquitetura e recuperação](infra-v1.md).

## Quem faz o quê

| Perfil | Responsabilidade |
| --- | --- |
| sales | Cria solicitações e consulta suas próprias compras. Trabalha também com pedidos e parcelas. |
| manager | Decide a alçada de gestão. Não libera a etapa financeira. |
| finance | Confere valores acima de R$ 5.000 após a decisão da gestão. |
| lab | Confere mapeamentos do Protheus Lab e mensagens EAI. A fila omite os dados do fornecedor. |
| wms | Movimenta estoque e conduz as etapas de produção e inspeção. |
| fiscal | Confere notas e divergências. |
| tms | Opera remessas, ocorrências, entregas e devoluções. |
| viewer | Consulta áreas autorizadas sem alterar documentos. |
| admin | Consulta controles e eventos, opera as áreas e pode assumir uma alçada. |

Em ambiente autenticado, o solicitante não pode aprovar a própria compra e uma mesma conta não pode decidir as duas alçadas. A demonstração aberta permite percorrer os papéis com um operador. O papel de qualidade industrial ainda é compartilhado com o armazém. Antes de adotar em produção, defina se a política interna exige inspetor independente.

A lista de acesso existente é preservada pelo instalador. Para uma instalação anterior, crie contas próprias de gestão e financeiro segundo o [guia de identidade](identity.md). Não copie credenciais da demonstração para um serviço público.

## Revisão e limites

Na revisão independente de código, o cancelamento em Vendas passou a verificar também o vínculo com o EAI. A fila verifica o recibo corrente e exclui documentos do percurso controlado. O servidor aplica escopo de tarefas na criação e na conclusão. As consultas dos indicadores filtram a empresa. O assistente confere identidade, papel e atualidade dos dados novamente antes de gravar um lote de tarefas.

Reproduza as verificações com `node --test tests/exchange.test.ts tests/assistant-v1.test.ts tests/platform.test.ts` e `npm run access`. A revisão estática e os testes locais não constituem certificação de segurança. Mantenha a simulação isolada de dados reais. Para avaliar ambientes externos, consulte o [escopo de homologação](homologacao.md).
