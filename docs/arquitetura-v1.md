# Arquitetura da candidata 1.0

Um pedido e uma solicitação de compra têm ciclos distintos. A venda nasce em Pedidos. Seu recibo no Protheus Lab preserva o valor original. Uma compra começa no Flow. A aprovação cria uma mensagem na mesma transação local. O operador pode verificar o recibo ou recuperar uma confirmação perdida sem duplicar o efeito. Industry lança unidades no estoque após aprovação de qualidade.

```mermaid
flowchart LR
  React[Portal React] --> API[Fastify por empresa]
  React --> Web[SQLite na aba de simulação]
  API --> Dom[Domínios e permissões]
  Web --> Dom
  Dom --> Flow[Compras e alçadas]
  Dom --> Lab[Pedidos e Lab]
  Dom --> Fab[Industry]
  Fab --> WMS[Estoque e lotes]
  Lab -->|JSON| PO[Angular e PO UI]
  Lab --> EAI[Mensagens EAI]
  Flow --> EAI
  EAI -->|Chave estável| ERP[Destino simulado]
  EAI -. Arquivo explícito .-> Ext[Serviço local opcional]
  Ext --> Broker[RabbitMQ]
  Broker --> Consumer[Consumidor]
  Consumer --> PG[(PostgreSQL)]
  Consumer --> Cache[(Redis)]
  Dom --> Log[Auditoria e monitoramento]
```

## Separação de responsabilidades

O servidor abre uma base por empresa. A permissão vem da sessão. Empresa e filial dos recibos são vínculos dentro dessa base. A demonstração mantém uma cópia por aba e recebe dados sintéticos. A área de ensaios usa bases descartáveis, separadas das operações. O serviço externo opcional recebe o evento mínimo exportado pelo operador. Credenciais e conectividade de infraestrutura ficam fora do navegador.

- Administradores consultam o monitoramento e executam ensaios. Na simulação aberta um operador percorre os papéis para demonstrar o processo. Na instalação autenticada, autor, gestão e financeiro têm identidades distintas.
- Vendas solicita compras. O perfil manager decide a primeira alçada. O perfil finance confirma valores acima de R$ 5.000. Cada mudança verifica versão e registra responsável e data.
- O perfil de armazém pode produzir e receber materiais. O leitor consulta a produção. A aprovação final de qualidade segue os controles do módulo.
- A IA sugere ações a partir das ferramentas autorizadas. Alterações requerem confirmação da conta proprietária. O servidor nunca delega autorização a texto gerado.

## Atualização e retorno

Pare gravações, gere uma cópia pelo processo de backup e confira a restauração em diretório separado antes de atualizar uma instalação persistente. Novas tabelas e índices são aditivos. A simulação web pode ser reiniciada sem afetar o servidor. A versão 0.4 permanece no commit fd7a143. Para voltar, mantenha os arquivos novos em quarentena, restaure a cópia prévia e reconcilie manualmente os eventos posteriores antes de reabrir gravações. Nunca aponte dois servidores de versões diferentes para o mesmo arquivo de dados.

## Aceite

Separe nos resultados a execução local, os testes em navegador isolado, a demonstração pública anterior e a eventual validação no fornecedor. Nenhum recibo local equivale a aceite do Protheus ou do Fluig. Tempos medidos em loopback servem para comparar versões no mesmo ambiente.
