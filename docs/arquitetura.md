# Arquitetura da EDY Suite

Este documento descreve a base até a versão 0.4. Para as novas frentes, consulte a [arquitetura da candidata 1.0](arquitetura-v1.md).

## Problema

Uma ligação sobre quatro coletores exige uma resposta sobre o mesmo pedido em vendas, armazém e transporte. O identificador comercial permanece estável. A etapa atual, o saldo, a conferência fiscal e o comprovante têm fontes e responsabilidades distintas. Assim a equipe consegue distinguir produto reservado, separado, embarcado e entregue.

## Mapa de execução

```mermaid
flowchart TB
  Pessoa[Operador] --> Portal[Central React]
  Portal -->|HTTP mesma origem| API[Fastify]
  API --> Sessao[Perfil e validação]
  Sessao -->|Empresa autenticada| Banco[Arquivo da empresa]
  Banco --> TX[Transação SQLite]
  Sessao --> Identidade[Contadores TOTP na matriz]
  Banco -->|Consulta| Consulta[Leituras por área]
  TX --> Comercial[Pedidos e clientes]
  TX --> Estoque[Warehouse]
  TX --> Fiscal[Fiscal]
  TX --> Transporte[Logística]
  TX --> Lab[Protheus Lab]
  Comercial & Estoque & Fiscal & Transporte & Lab --> DB[(SQLite WAL)]
  Consulta --> DB
  Consulta --> BI[Intelligence]
  BI --> DB
  DB -->|Ocorrência ou divergência| Fila[Tarefas]
  Fila --> Portal
  API -->|Pergunta| Router[Regras de domínio]
  Router -.->|Se necessário| IA[Qwen local com LoRA]
  IA -->|Área sugerida| Perm[Permissão]
  Router --> Perm
  Perm --> Consulta
  CRM[EDY CRM] -->|CSV| Comercial
  ERP[EDY Enterprise] -->|CSV de vendas| BI
  HD[EDY Help Desk] -->|JSON Tickets| BI
  Comercial -->|Caixa de saída em demo| Connect[EDY Connect]
  Connect -->|Resumo e aceite| Portal
  Flow[EDY Flow] -->|Resumo em demo| Portal
```

Os blocos representam responsabilidades. Portal, API, dados e regras da Suite rodam em uma implantação. O classificador usa um processo Python local, opcional. Connect e Flow têm ciclo de vida independente. CRM, Help Desk e Enterprise continuam donos dos dados que exportam. Cada tela da Suite carrega seu próprio código sob demanda.

## Decisões

| Escolha                               | Motivo                                                             | Limite e critério de evolução                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Monólito modular                      | Reserva e alteração do pedido precisam de uma transação simples    | Extrair serviços só com uma necessidade medida de escala ou isolamento                                           |
| SQLite em WAL e um processo           | Instalação local reprodutível e sem servidor de banco              | Um escritor por vez. Para múltiplas instâncias, ensaiar migração PostgreSQL, bloqueios, reconciliação e reversão |
| Número inteiro em centavos            | Evitar diferenças de arredondamento no produto por quantidade      | A fronteira do Connect converte para reais. Valores de BI ficam separados por origem                             |
| Registro de operação por ator e chave | Repetir a confirmação sem repetir a gravação                       | Definir janela de retenção e compactação antes de operar por longos períodos                                     |
| Adaptador local treinado em português | Classificar perguntas sem enviar a base operacional para terceiros | Uma intenção por consulta. Medir erros por área em nova amostra antes de ampliar autonomia                       |
| Laboratório e adaptadores de arquivo  | Permitir teste sem credencial de cliente                           | Validar versões, ambientes e contratos com os respectivos responsáveis antes de habilitar escrita externa        |

## Estados e invariantes

```mermaid
stateDiagram-v2
  [*] --> Confirmado
  Confirmado --> Cancelado: cancelar antes de reservar ou enviar
  Confirmado --> Reservado: reservar saldo suficiente
  Reservado --> Confirmado: liberar
  Reservado --> Separado: separar
  Separado --> EmTransito: despachar com código único
  EmTransito --> EmTransito: registrar ocorrência ou progresso
  EmTransito --> Entregue: informar comprovante
  Entregue --> [*]
  Cancelado --> [*]
```

Um pedido operacional tem um SKU. Uma [venda agrupada](batches.md) reúne de dois a vinte pedidos, com separação, nota, despacho e entrega por parcela. A devolução física após a entrega registra quantidades e valor pelo preço original, recompõe o estoque e preserva o histórico de transporte. O preço do pedido é copiado na criação. O endereço e o saldo pertencem ao produto. O disponível é a diferença entre saldo físico e reservado. O banco restringe o reservado ao intervalo entre zero e o físico. A separação preserva a reserva. O despacho desconta as duas quantidades na mesma transação. Não existe baixa de estoque ao importar uma nota ou gerar uma simulação.

O Fiscal pode associar uma NF-e ao pedido. Uma divergência cria uma tarefa identificada pela nota. O encaminhamento para revisão exige justificativa. Na operação manual independente, a conferência não é pré-requisito do despacho. Na venda guiada, uma recusa fiscal bloqueia a expedição e o recebível. Os demais painéis não podem antecipar as transições de um percurso ativo. Esse ponto precisa de uma política explícita por operação antes de uso empresarial.

O transporte registra eventos e comprovante textual. Cada ocorrência gera uma tarefa distinta. A entrega e a conclusão da tarefa são decisões separadas, para preservar a verificação do ocorrido.

## Persistência e conflitos

| Grupo        | Tabelas e relação                                                                                                                                               |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comercial    | `orders.productId` referencia `products.id`. `sales_clients` deduplica nome e cidade. `sales_outbox` guarda o pedido, uma chave de envio, o conteúdo e o recibo |
| Armazém      | `wms_moves` relaciona produto, pedido, tipo de movimento, operador e posição posterior                                                                          |
| Transporte   | `tms_shipments` admite uma remessa por pedido. `tms_events` preserva seu histórico                                                                              |
| Fiscal       | `fiscal_notes` tem chave de acesso única, vínculo opcional ao pedido, itens e divergências em JSON. `fiscal_events` registra revisões                           |
| Lab          | `lab_clients`, `lab_products` e `lab_receipts` separam mapeamentos e recibos por empresa e filial                                                               |
| Intelligence | `bi_feeds` mantém o resumo mais recente de cada origem, com versão, data e totais                                                                               |
| Simulação    | `scenario_runs`, `scenario_events` e `scenario_receivables` ligam pedido, eventos de integração, chamado e recebimento                                          |
| Assistente   | `assistant_jobs` registra propostas, confirmação, progresso e destino dentro do banco da empresa                                                                |
| Plataforma   | `tasks`, `operations`, `audit` e `settings` guardam a fila, repetição de comandos, atividade e perfil da base                                                   |

As escritas locais passam por `BEGIN IMMEDIATE`. Uma versão antiga de documento é recusada com 409. Uma repetição com o mesmo ator, chave, rota e conteúdo recupera o resultado original. A mesma chave com outro conteúdo é recusada. A prévia fiscal e as perguntas do assistente dispensam a persistência de respostas. Falhas de validação desfazem o conjunto da escrita.

O envio ao Connect grava a intenção antes da chamada HTTP. Uma falha de comunicação deixa o item pendente. O operador reenvia e a chave permanece estável. O aceite confirma apenas a entrada no Connect. A execução do destino é consultada naquele sistema. Não há transação distribuída nem promessa de entrega única fora do receptor testado.

## Contrato de acesso

A demonstração não exige login e escuta apenas na interface local. A instalação autenticada admite [sessões com TOTP e OpenID Connect](identity.md). O servidor vincula cada identidade a um perfil e a uma empresa. A camada de dados abre um arquivo por empresa e verifica o perfil e os metadados de cada banco. Todos os perfis visualizam o resumo comum da Central, incluindo cliente, cidade e produto. Documentos adicionais e tarefas seguem a área, com fila administrativa reservada. O acesso a dados comuns ainda exige revisão de minimização por empresa e filial para uso com registros reais.

O modelo sugere uma área de consulta. As [ações do assistente](assistente.md) seguem um catálogo de operações. Após a confirmação, o servidor processa as etapas pelos mesmos serviços usados na interface. A transação reúne o efeito no documento, sua auditoria e o avanço da fila. O servidor rejeita comandos fora do perfil e versões desatualizadas. As [medições](modelo.md) documentam acertos e erros do classificador.

## Caminho de entrega

| Fase                     | Entrega e critério de aceite                                                                                                                         | Situação                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1. Contratos             | Estados, perfis, dinheiro, chaves, dados fictícios, recuperação em SQLite                                                                            | Local verificado                                                             |
| 2. Operação              | Pedido, reserva, liberação, separação, despacho, incidente e entrega com versões e saldo conferidos                                                  | Local verificado                                                             |
| 3. Especialistas         | Laboratório por filial, conferência de XML, atividades e tarefas                                                                                     | Local verificado                                                             |
| 4. Ecossistema           | Importadores dos três formatos, resumo dos dois serviços e envio repetível ao Connect                                                                | Formatos locais e serviços de demonstração                                   |
| 5. Inteligência          | Indicadores, CSV, treinamento LoRA, teste reservado e inferência pela API                                                                            | Medido localmente                                                            |
| 6. Interface             | Revisar desktop, celular, zoom, tema, teclado, diálogos, avisos e navegação do pedido                                                                | Ver [evidências](verificacao.md)                                             |
| 7. Piloto privado        | Imagem, sete perfis, backup íntegro e reabertura em ambiente isolado                                                                                 | Local verificado                                                             |
| 8. Segurança dedicada    | Separar empresas, mapear dados pessoais, SSO, MFA, rotação, TLS, trilha externa, modelo de ameaças e teste de restauração externa                    | [Controles locais e pendências externas](seguranca.md)                       |
| 9. Homologação           | Validar contratos em ambiente autorizado de Protheus e Fluig, conferir layouts e aprovações com o responsável fiscal e integrar transportadoras      | [Ensaio offline](homologacao.md) e validação externa pendente                |
| 10. Operação empresarial | Múltiplos itens, entregas parciais, devoluções, reconciliação, filas supervisionadas, observabilidade, metas de carga, ensaio de migração e rollback | Grupos e monitoramento locais. Faltam metas de produção e migração em escala |
| 11. Divulgação           | Vídeo contínuo com telas reais, revisão do autor e decisão de publicação                                                                             | Privada                                                                      |

## Como reproduzir

Consulte o [README](../README.md), os [testes da API](validacao-api.md), a [operação e restauração](infra.md) e o [roteiro para verificar a interface](verificacao.md). A base de demonstração deve permanecer fictícia. Preserve o banco e os adaptadores de cada versão antes de atualizar. Em caso de regressão, pare as gravações, abra uma cópia compatível com a versão anterior em ambiente separado e reconcilie os documentos criados depois da cópia.
