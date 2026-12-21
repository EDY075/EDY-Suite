# EDY Suite

Coordenação assume shared.ts, esquema comum de pedidos e produtos, API e sessão, shell e CSS base, Central, BI, conectores, infraestrutura, testes integrados e documentação. ECC Lab assume somente arquivos lab, ECC logística assume wms e tms e ECC Fiscal assume fiscal. Todos usam contrato comum. Revisão em contexto separado após a integração. Nenhum projeto vizinho será modificado.
Após confirmação de escopo, coordenação assume também sales com ponte CSV, suporte, integração Enterprise, apresentação cinematográfica e validação local. Área lab é Protheus Lab, fiscal é conferência documental de NF-e.

A revisão independente encontrou a possibilidade de resultados de outro cliente, tarefas de administração na fila geral, armazenamento da prévia fiscal, transição fiscal sem tarefa e perda do filtro por pedido. Foram corrigidos os filtros, as permissões, o armazenamento e os atalhos. Os testes de regressão estão em tests/suite.test.ts, tests/ui.mjs e tests/access.mjs.

## Ciclo 0.2

Coordenação cuida de autorização, isolamento por empresa, integração de identidade, monitoramento, vídeo e aceite. Implementação comercial assume exclusivamente server/batches.ts, src/batches.tsx e CSS próprio, testes e guia do módulo. Implementação de identidade assume server/identity.ts e seus testes e guia. Operações assume infraestrutura de backup externo opcional, restore e TLS em scripts e infra dedicados. Revisão independente posterior sem edições. Testes sempre com bancos isolados. Nenhuma publicação ou alteração em repositórios vizinhos.
A revisão independente do ciclo 0.2 cobre identidade, isolamento por empresa, contingência, trilha operacional e devoluções. A coordenação verifica os apontamentos e executa a validação integrada.
No fechamento, operações mantém o cofre e o backup legado, a implementação comercial trata a leitura líquida no Intelligence e a coordenação cuida das demais correções e validação final. Revisão independente sem edições.
Complementos do piloto sob coordenação. A implementação de integração prepara um ensaio offline de contrato do Lab e do processo de aprovação em arquivos próprios. A revisão independente confere novamente o isolamento e o cofre. A coordenação cuida da experiência, do assistente e da verificação do pacote.

A revisão de fechamento indicou três ajustes incorporados pela coordenação. O perfil TLS reserva IPs separados para aplicação e proxy, o retorno OIDC informa as demais abas sobre a troca de conta e a matriz registra as filiais abertas para detectar ausências. Os testes de plataforma e cofre cobrem os cenários locais. O ambiente do provedor corporativo permanece fora desse ensaio.

## Ciclo 0.3

A coordenação mantém os contratos compartilhados, liga a nova área à API, constrói o mapa e o percurso interativo e valida o pacote. A implementação de processos assume server/scenario.ts, seus testes e guia de negócio. A implementação de aprendizagem fica com ai/, server/router.ts, testes do modelo e o guia de reprodução. A revisão independente avalia o fluxo integrado depois da montagem. Somente instalações isoladas com dados de demonstração participam do percurso. Sem escrita nos produtos vizinhos, serviços externos, publicação ou nova gravação neste ciclo.
A pesquisa editorial fica restrita ao planejamento privado de menções futuras no LinkedIn. A pessoa responsável registra nomes e fontes em artifacts/planejamento-linkedin, sem postagem, marcações, mensagens ou atuação na interface do usuário.
Revisão de 0.3 em contexto separado e somente leitura. Escopo de estados, integração com módulos, permissões de demonstração, privacidade, fluxo automático e retomada. A coordenação implementa também a conciliação de indicadores.

A equipe de interface assume temas, componentes e marca em CSS, HTML e SVG. A equipe do operador cuida do catálogo interpretado e seus testes. A coordenação implementa a fila persistente, a autorização, o histórico, a navegação e a validação conjunta. Uma revisão separada examina esses contratos.

A revisão do operador encontrou interpretações ambíguas, uma permissão ausente para grupos e o agendamento antecipado da recuperação da fila. A implementação restringiu a gramática, incluiu a criação de grupos, iniciou a recuperação após a validação de identidade e limitou a retenção de resumos. A verificação integrada aprovou 65 testes, 638 combinações de tela, os sete perfis e a troca de sessão em duas abas. O ensaio é local e a demonstração permanece privada.

## Versão 0.4.0

A coordenação integrou a publicação isolada da demonstração e a revisão do código. A equipe de temas atualizou as três paletas. A equipe de classificação reproduziu os conjuntos e entregou o adaptador em separado. Dois revisores examinaram os controles locais e o pacote estático. O vídeo preserva as edições anteriores.
