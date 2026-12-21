# Assistente local da EDY Suite

As referências explícitas, como o código de um pedido ou a palavra “chamados”, passam por regras. Para uma frase como “O que está em rota para Fortaleza?”, o processo Python sugere Logística. A API Node verifica o acesso do usuário e usa o banco da aplicação para responder. O Python recebe uma frase e um identificador de correlação. Não recebe credenciais, tabelas nem permissão para executar ações.

## Resultado deste treino

A base [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct) foi adaptada para classificação de sequências com [LoRA e PEFT](https://huggingface.co/docs/peft/en/package_reference/lora). O modelo classifica a intenção em nove áreas. Ele não redige respostas abertas, não consulta cadastros diretamente e não aprende com o uso em tempo real.

### Medições da versão 0.3.0

| Conjunto                                | Adaptador anterior |            Atual |
| --------------------------------------- | -----------------: | ---------------: |
| Validação                               |           77 de 90 | 83 de 90 (92,2%) |
| Teste histórico                         |           71 de 90 | 81 de 90 (90,0%) |
| Segunda amostra, exclusiva desta rodada |        Sem medição | 42 de 45 (93,3%) |

Cada frase pede a seleção de uma área. As medições consideram apenas a primeira classe prevista pelo adaptador. A aplicação também usa permissões, referências explícitas, um limiar de confiança de 0,72 e regras de busca. A taxa de acerto da classificação não mede se o atendente recebeu a resposta completa.

| Área            | Chave    | Histórico anterior, de 10 | Histórico atual, de 10 | Segunda amostra, de 5 |
| --------------- | -------- | ------------------------: | ---------------------: | --------------------: |
| Comercial e CRM | sales    |                         5 |                      7 |                     4 |
| Warehouse       | wms      |                         9 |                      9 |                     5 |
| Logística       | tms      |                        10 |                      8 |                     4 |
| Fiscal          | fiscal   |                         9 |                      9 |                     4 |
| Protheus Lab    | lab      |                         8 |                      9 |                     5 |
| Intelligence    | bi       |                         7 |                     10 |                     5 |
| Connect         | connect  |                         6 |                      9 |                     5 |
| Flow            | flow     |                         8 |                     10 |                     5 |
| Help Desk       | helpdesk |                         9 |                     10 |                     5 |

A pontuação geral aumentou, com uma regressão em Logística no conjunto histórico. Na nova amostra o modelo interpretou a coleta de uma encomenda pela transportadora como uma consulta de armazém. Também confundiu uma venda com o laboratório e uma chave de documento auxiliar com transporte. Uma pontuação softmax elevada não garante que a resposta esteja correta. Uma pergunta fora das nove áreas sempre concorre com alguma delas.

### Treino e escolha da versão

- O conjunto reúne [perguntas originais](../ai/prompts.json), [variações](../ai/variations.json) e [270 novas perguntas de operação](../ai/operations.json), 30 por área. São 720 entradas em português antes das variações automáticas e 1.755 depois. O classificador lê até 63 tokens de texto e uma posição final.
- O [registro de treinamento](../ai/training.json) identifica a revisão da base, as perdas por época e o desempenho na validação. O ajuste usa 548.736 parâmetros treináveis, LoRA em q_proj e v_proj com posto 8, alpha 16, dropout 0,05 e a camada score. A execução com AdamW, taxa máxima de 0,00035, lote 16 e cinco épocas percorreu 550 passos em 62,3 segundos no laço de treino e validação da RTX 3060 Ti com BF16.
- Um candidato com 84 acertos na validação não atingiu o limiar para uma consulta de encomendas já recebidas. A seleção passou a exigir seis classificações do [teste de protocolo](../ai/smoke.py) e duas consultas operacionais acima do limiar. A quarta e a quinta épocas passaram nas oito verificações e acertaram 83 de 90 na [validação](../ai/validation-result.json). A quarta venceu pelo menor valor de entropia cruzada. A avaliação recarregou os pesos salvos.
- O script verifica sobreposição entre treino, [validação](../ai/validation.json), [teste histórico](../ai/holdout.json), [segunda amostra](../ai/field-check.json) e as oito consultas de seleção. A comparação ignora caixa, pontuação, espaços e acentos. Perguntas semanticamente próximas ainda podem existir.
- O teste histórico foi medido em versões anteriores e num candidato inicial. Uma de suas frases também integra o [teste funcional da API](../tests/model.mjs), por isso essa frase fica fora da seleção de época. A segunda amostra foi escrita separadamente para conferir a versão indicada pela validação. Nenhum dos dois conjuntos de teste entra no cálculo de gradientes ou na pontuação de seleção. Ambos são pequenos, sintéticos e preparados no próprio projeto. Não estimam com precisão o desempenho em consultas empresariais reais.
- Consulte os [erros históricos desta versão](../ai/evaluation.json) e os [resultados da segunda amostra](../ai/field-result.json). Preserve um conjunto novo para a próxima rodada de avaliação.

## Reprodução em Windows

Execute da raiz do repositório em PowerShell. A execução registrada usou Python 3.12.15, uv e CUDA 12.8. O diretório `.cache` fica fora do Git. O script de aquisição busca somente os seis arquivos da revisão indicada e compara SHA-256. Os hashes representam a cópia usada nesta execução. Consulte a [licença da base](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/blob/7ae557604adf67be50417f59c2c2f167def9a775/LICENSE) antes de redistribuir artefatos.

```powershell
$env:UV_CACHE_DIR = "$PWD/.cache/ai-uv"
$env:UV_PYTHON_INSTALL_DIR = "$PWD/.cache/python"
$env:PYTHONUTF8 = "1"
$env:TEMP = "$PWD/.cache/ai-tmp"
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:TEMP
uv venv .cache/ml --python 3.12
$py = ".cache/ml/Scripts/python.exe"
uv pip install --python $py torch==2.8.0 --index-url https://download.pytorch.org/whl/cu128
uv pip install --python $py -r ai/requirements.txt
& $py ai/fetch.py
```

Após a preparação, o treino e a inferência funcionam sem rede. Para usar o pacote EDY-Suite-LoRA-0.3.0.zip, extraia a árvore ai/adapter na raiz de uma instalação sem adaptador. Preserve os pesos anteriores antes de trocar versões e reinicie a instância que usa o modelo.

Com o adaptador instalado, execute a verificação e a avaliação. A avaliação grava os relatórios em ai/.

```powershell
& $py ai/smoke.py
& $py ai/model.py evaluate
npm run test:model
```

Para repetir o treino sem substituir os pesos em uso, escolha um nome ainda livre. O exemplo usa `.cache/rodada-03`. O comando de validação mede apenas o conjunto destinado à seleção. Reserve a avaliação completa para depois de fixar a versão.

```powershell
& $py ai/model.py train rodada-03
& $py ai/model.py validate rodada-03
& $py ai/smoke.py rodada-03
& $py ai/model.py evaluate rodada-03
```

Sem nome de experimento, os pesos ficam em ai/adapter e os relatórios em ai/. O treino recusa um diretório de pesos preexistente. A semente fixa ajuda na reprodução e a precisão pode variar conforme o hardware.

O aviso inicial sobre `score.weight` ocorre ao carregar a base sem cabeça de classificação. A próxima etapa treina ou restaura essa camada junto com o adaptador. O teste de protocolo exige seis classificações específicas e o descarte de três entradas inválidas.

## Operação

Com `.cache/ml`, `.cache/qwen` e `ai/adapter` presentes, [router.ts](../server/router.ts) inicia o processo sob demanda. Pesos e adaptador ficam fora do pacote de código. A opção `EDY_MODEL=off` desabilita o modelo. O adaptador usa entrada e saída UTF-8 com uma linha JSON por consulta. Uma entrada válida tem a forma `{"id":1,"text":"Como está minha entrega?"}`. A saída tem os campos `id`, `area` e `confidence`. Mensagens técnicas vão para stderr.

No ensaio local da API com base temporária em memória, a primeira resposta levou 5.792 ms com carregamento e as duas seguintes levaram 41 e 50 ms. As três foram atendidas com o modelo local. O teste cobre rota, localização em estoque e chegada das encomendas. A amostra curta em série não mede desempenho sob carga.
