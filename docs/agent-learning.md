# Critérios iniciais

O EDY Flow verificou o benefício de uma chave única de criação e versão em decisões concorrentes. O EDY Connect separa o aceite de um envio da confirmação do destino. Nesta suíte, a camada comum controla idempotência por operação, transação e autenticação. Cada domínio valida dados, confere a versão do documento no comando e registra suas próprias transições. Testes usam bases isoladas.
