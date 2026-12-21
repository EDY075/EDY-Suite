# Demonstração anterior da EDY Suite · 0.2.0

Registro privado da versão anterior. Veja o [percurso atualizado](cenario.md) para experimentar o ecossistema atual.

Um cliente quer saber se os quatro coletores já saíram. A demonstração acompanha o pedido PV-00001 até a consulta do despacho. As telas são gravações do ambiente de demonstração, com dados fictícios.

| Tempo do vídeo | O que observar                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 0 a 6,4 s      | Seleção do pedido e percurso na Central.                                                                                   |
| 6,4 a 18,3 s   | Importação de empresas do CRM por CSV e busca pelo pedido. As quatro unidades de R$ 375 somam R$ 1.500.                    |
| 18,3 a 28,4 s  | Envio ao Connect, consulta à execução, simulação do pedido no Protheus Lab e leitura de uma solicitação de compra no Flow. |
| 28,4 a 36,6 s  | Reserva de quatro entre 92 unidades físicas. O saldo livre passa a 88.                                                     |
| 36,6 a 46,4 s  | Separação, conferência da nota 4123 e despacho com o código RTE-1208.                                                      |
| 46,4 a 51,4 s  | Registro de um desvio na rota e tarefa automática na Central.                                                              |
| 51,4 a 59,5 s  | Indicadores, volume e importação de resumos do Enterprise e do Help Desk.                                                  |
| 59,5 a 68,5 s  | Consulta pelo assistente e conferência de que o pedido está em trânsito.                                                   |
| 68,5 a 71,1 s  | Assinatura animada da marca.                                                                                               |

## Escopo da demonstração

O navegador usa uma sessão de teste isolada. Suite e Connect trocam o pedido por HTTP com bancos temporários. O destino ERP do Connect é simulado. O Protheus Lab gera um recibo local. A aprovação de compra do Flow é uma consulta independente. O CRM, o Enterprise e o Help Desk aparecem pelos importadores da suíte, usando os exemplos de cada formato. A conferência fiscal é interna. A resposta exibida pelo assistente utiliza a busca local.

## Edição privada

O roteiro foi preparado pelo Brag. O HyperFrames monta 18 tomadas, movimentos de câmera, legendas e ambiência tonal. O RAEA produz a vinheta final. A edição da versão 0.2.0 usa a voz Fola em português brasileiro, gerada em uma tomada pelo Gemini 3.8 Flash TTS no Google AI Studio. Oito trechos da conversa guiam a montagem e as 26 legendas. A voz mantém o ritmo da gravação. As animações mostram a multiplicação do preço e o saldo de estoque durante a explicação.

O material de produção fica fora do pacote de código. Na estação de edição, o diretório `brag-output/filme/fola-01/` reúne vídeo, capa, legendas e a composição. A prévia anterior foi preservada. A publicação depende da revisão do autor.
