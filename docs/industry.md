# EDY Industry

O painel Produção industrial liga os componentes à montagem, à inspeção e ao saldo do Warehouse. A simulação usa centros de trabalho A e B, com seis e oito minutos planejados por unidade. A carga soma o tempo integral das ordens planejadas, reservadas, paradas e em montagem. O operador escolhe qual iniciar. Cada centro aceita uma montagem ativa e permanece ocupado na parada.

## Conferir uma parada em dois minutos

1. Em uma base de demonstração nova, planeje quatro coletores no centro A. O cálculo exige quatro placas lógicas, oito células e quatro módulos ópticos. Confira os 24 minutos previstos.
2. Reserve o material, inicie a montagem e registre uma parada por falha do sensor. A conclusão permanece bloqueada até registrar o reparo.
3. Retome a montagem, envie para inspeção e aprove três unidades. A quarta fica rejeitada. Antes da liberação, o produto ainda tem 92 unidades no estoque da demonstração nova.
4. Libere o lote. O saldo passa a 95 unidades. Abra o Warehouse e consulte o movimento pelo número da ordem. De volta à produção, procure OP-00001, LT-00001 ou INI-CELL para conferir os lotes de origem.

Em uma segunda base nova, planeje 25 coletores. Das 50 células necessárias, 48 estão disponíveis. **Repor CELL** abre a entrada das duas restantes. Informe um lote novo. Após a reserva, o histórico da ordem relaciona os dois lotes. O leitor LEI-200 consome apenas uma célula por unidade.

## Regras

- A estrutura de produto é fixa e de um nível. O cálculo mostra a falta líquida por ordem, considerando as reservas ativas. As entradas usam lote único. O consumo respeita a ordem de entrada (FIFO). Cancelar antes da montagem libera as reservas. Depois do início a matéria-prima já foi consumida.
- Ao fechar uma montagem, o centro acumula o total produzido, inclusive rejeições. A partir de 40 unidades, a próxima montagem exige manutenção preventiva. A revisão só ocorre com o centro desocupado. A parada corretiva conserva o contador da preventiva.
- A taxa de aprovação divide unidades aprovadas por inspecionadas. O tempo de reparo soma paradas encerradas, em minutos inteiros. O indicador de unidades liberadas soma apenas entradas confirmadas. As cinco últimas entradas de componentes e os 50 últimos eventos de cada ordem aparecem no painel.
- Administrador e Warehouse podem escrever. O perfil de consulta apenas lê. Os dados são separados pelo banco da empresa. O perfil privado exige cadastro dos produtos no Warehouse e entradas dos componentes.
- O esquema é aditivo. As tabelas ind_centers, ind_orders, ind_lots, ind_allocations e ind_log guardam centros, ordens, materiais, vínculos e histórico. O recebimento de produto acabado usa a operação existente do Warehouse dentro da mesma transação com versão e auditoria. A reversão para uma instalação anterior requer cópia consistente e conciliação dos lançamentos posteriores.
- Este piloto não otimiza turnos, não emite ordens de compra e não apura custos industriais. A rastreabilidade acompanha as entradas de material até o lote recebido no armazém.

## API

GET /api/industry/board aceita sku, qty, q, offset e id. A pesquisa retorna oito ordens por página. O painel aceita o endereço #industry?op=1.

Os comandos usam POST /api/industry/{ação} e a chave de idempotência da suíte. plan recebe sku, qty e center. receive recebe material (CPU, LENS ou CELL), lot e qty. service recebe center, version do centro e note. Os demais comandos recebem id e version da ordem. reserve, cancel, start, finish e release usam somente esses dois campos. stop exige reason, repair exige note e inspect exige approved. A versão muda a cada transição.

## Evidências

Execute `node --test tests/industry.test.ts` e `node tests/industry-ui.mjs`. Quatro testes SQLite em memória cobriram reservas em disputa, duplicação, FIFO, reparo, preventiva, rejeição, permissão e reversão por falha do estoque. A concorrência aqui reproduz decisões obsoletas em transações sequenciais. O cenário integrado maintenance registrou oito ações e três entradas unitárias em um só movimento.

No componente isolado com sql.js temporário, Playwright e Chrome sem interface, foram verificadas 152 combinações sem excesso horizontal observado. O ensaio inclui fila com 14 ordens, paginação, consulta pelo perfil de leitura, foco, recepção repetida, parada, inspeção e liberação parcial. As amostras axe do planejamento, inspeção e lote nos três temas não apontaram violações nas regras selecionadas. A matriz e as imagens sintéticas ficam em .cache/industry/.

- Larguras CSS de 320, 360, 390, 430, 768, 820, 1024, 1280, 1366, 1440, 1536, 1920, 2560 e 3840 pixels, com retrato, paisagem e limites dos contêineres.
- Texto a 200% em 390 × 844, com movimento reduzido. A largura reduzida simula o efeito do zoom.
- Faltam validação física de celulares e tablets, teclado virtual, escala real do sistema, zoom nativo e comparação no monitor pessoal.
