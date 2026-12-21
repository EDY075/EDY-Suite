# Demonstração do EDY Suite

Um cliente quer saber se os quatro coletores já saíram. A demonstração acompanha o pedido PV-00001 até a consulta do despacho. As telas são gravações do ambiente de demonstração, com dados fictícios.

| Tempo da prévia | O que observar                                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 0 a 7,4 s       | Seleção do pedido e percurso na Central.                                                                                   |
| 7,4 a 20,8 s    | Importação de empresas do CRM por CSV e busca pelo pedido. As quatro unidades de R$ 375 somam R$ 1.500.                    |
| 20,8 a 34 s     | Envio ao Connect, consulta à execução, simulação do pedido no Protheus Lab e leitura de uma solicitação de compra no Flow. |
| 34 a 45 s       | Reserva de quatro entre 92 unidades físicas. O saldo livre passa a 88.                                                     |
| 45 a 59 s       | Separação, conferência da nota 4123 e despacho com o código RTE-1208.                                                      |
| 59 a 66,8 s     | Registro de um desvio na rota e tarefa automática na Central.                                                              |
| 66,8 a 79,6 s   | Indicadores, volume e importação de resumos do Enterprise e do Help Desk.                                                  |
| 79,6 a 93,2 s   | Consulta pelo assistente e conferência de que o pedido está em trânsito.                                                   |
| 93,2 a 95,8 s   | Assinatura animada da marca.                                                                                               |

## Escopo da demonstração

O navegador usa uma sessão de teste isolada. Suite e Connect trocam o pedido por HTTP com bancos temporários. O destino ERP do Connect é simulado. O Protheus Lab gera um recibo local. A aprovação de compra do Flow é uma consulta independente. O CRM, o Enterprise e o Help Desk aparecem pelos importadores da suíte, usando os exemplos de cada formato. A conferência fiscal é interna. A resposta exibida pelo assistente utiliza a busca local.

## Edição privada

O roteiro foi preparado pelo Brag. O HyperFrames monta 18 tomadas, movimentos de câmera, legendas e ambiência tonal. O RAEA produz a vinheta final. A primeira prévia inclui 26 legendas em português e ainda não tem narração. O roteiro reserva oito trechos para a voz Fola. O material de produção fica fora do pacote de código.

Na estação de edição, o diretório `brag-output/filme/previa/` reúne a apresentação, a capa e as legendas. O procedimento de sincronização da voz e de exportação de uma nova versão fica em `brag-output/filme/README.md`. A preparação da mídia é local e independente da publicação.
