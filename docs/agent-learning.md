# Critérios iniciais

O EDY Flow verificou o benefício de uma chave única de criação e versão em decisões concorrentes. O EDY Connect separa o aceite de um envio da confirmação do destino. Nesta suíte, a camada comum controla idempotência por operação, transação e autenticação. Cada domínio valida dados, confere a versão do documento no comando e registra suas próprias transições. Testes usam bases isoladas.

## Versão 0.2.0

- A revisão identificou que os eventos de autenticação passavam fora da seleção de empresa. Os testes do módulo de plataforma agora fazem login em duas empresas, repetem referências comerciais e comparam o assistente e os registros administrativos após reabrir os bancos.
- Uma instalação com sete perfis e duas abas atingiu o limite de consultas de sessão em um minuto. A consulta passou para 60 por minuto, mantendo 12 tentativas de login. O proxy informa o IP do cliente apenas pelo endereço interno configurado.
- A ausência de uma filial precisa ser distinguida de um cadastro novo. A matriz mantém a relação de empresas já criadas. A abertura e o cofre recusam o conjunto incompleto. No Windows os testes precisam fechar cada conexão SQLite antes de remover os diretórios temporários.
- A revisão de devoluções confirmou que uma entrada em estoque altera o líquido físico e preserva o valor bruto. O Intelligence confere os dois valores com os documentos originais e exporta a diferença.

## Versão 0.3.0

- Um pedido com nota rejeitada podia ser despachado por uma segunda tela. O servidor protege os documentos ativos dentro da transação e os testes exercitam o desvio pelos módulos independentes.
- A atualização silenciosa do endereço após o início da venda podia reiniciar a tela em uma mudança de tema. A chave da tela acompanha a navegação explícita. A matriz alterna o tema durante a reprodução.
- A confirmação de uma ação exige uma proposta por conta e por empresa. A execução recuperável grava o documento e o progresso juntos. Verbos como cancelar exigem um objeto inequívoco.
- O classificador melhorou no teste histórico agregado. A classe de Logística caiu de dez para oito acertos em dez. A avaliação por classe segue necessária.

## Candidata 1.0

- A venda poderia ser cancelada entre o enfileiramento EAI e o recibo. Um vínculo persistido na mesma transação agora protege o cancelamento. Os testes em tests/exchange.test.ts exercitam envio repetido, recibo divergente e alterações concorrentes.
- Uma confirmação perdida após a gravação requer consulta pela mesma chave. O ensaio em infra/v1 preservou eventos pendentes durante uma interrupção do RabbitMQ. A restauração comparou os recibos em outra base.
- Um indicador de fábrica sem amostra excedeu a largura em 7 pixels no portal a 390 pixels com texto ampliado. Permitir a quebra na linha inteira do indicador eliminou o excesso no ensaio de 754 combinações. Testar a página no portal continua necessário mesmo com a matriz isolada do componente.
