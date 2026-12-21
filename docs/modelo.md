# Assistente local da EDY Suite

As referências explícitas, como o código de um pedido ou a palavra “chamados”, passam por regras. Para uma frase como “O que está em rota para Fortaleza?”, o processo Python sugere Logística. A API Node verifica o acesso do usuário e usa o banco da aplicação para responder. O Python recebe uma frase e um identificador de correlação. Não recebe credenciais, tabelas nem permissão para executar ações.

## Resultado deste treino

A base [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct) foi adaptada para classificação de sequências com [LoRA e PEFT](https://huggingface.co/docs/peft/en/package_reference/lora). O modelo classifica a intenção em nove áreas. Ele não redige respostas abertas, não consulta cadastros diretamente e não aprende com o uso em tempo real.

| Medida          | Valor                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| Base            | Qwen2.5-0.5B-Instruct, revisão `7ae557604adf67be50417f59c2c2f167def9a775`                             |
| Dados de treino | 450 frases sintéticas em português, 1.215 entradas após variações                                     |
| Ajuste          | 548.736 parâmetros, LoRA em q_proj e v_proj com posto 8, alpha 16 e dropout 0,05, mais a camada score |
| Otimização      | AdamW, taxa máxima 0,00035, lote 16, 5 épocas e 380 passos                                            |
| Execução        | 44,01 s no laço de treino em RTX 3060 Ti com BF16, sem carga inicial                                  |
| Validação       | 77 acertos em 90 consultas (85,6%)                                                                    |
| Teste reservado | 71 acertos em 90 consultas (78,9%)                                                                    |

As 90 frases iniciais de validação orientaram a ampliação do vocabulário e das construções de pergunta. A primeira versão acertou 61 delas. Um segundo conjunto, separado, foi usado para o teste final. Cada conjunto tem dez frases por área e o avaliador rejeita duplicatas exatas ignorando caixa e espaços repetidos. Frases com sentido parecido ainda são possíveis. Os resultados medem somente o classificador, sem as regras da API, em dados sintéticos do próprio projeto. O tamanho da amostra impede estimar desempenho em empresas reais com precisão.

| Área            | Chave    | Acertos no teste, de 10 |
| --------------- | -------- | ----------------------- |
| Comercial e CRM | sales    | 5                       |
| Warehouse       | wms      | 9                       |
| Logística       | tms      | 10                      |
| Fiscal          | fiscal   | 9                       |
| Protheus Lab    | lab      | 8                       |
| Intelligence    | bi       | 7                       |
| Connect         | connect  | 6                       |
| Flow            | flow     | 8                       |
| Help Desk       | helpdesk | 9                       |

Exemplos de falha incluem encaminhar uma consulta sobre itens de um pedido ao Warehouse e tratar um evento de sincronização como uma venda. A pontuação softmax pode ser alta nessas situações. Ela não representa uma certeza calibrada. O servidor deve verificar permissões e identificar documentos independentemente da classificação. Uma intenção fora das nove áreas sempre concorre com uma das nove classes. A entrada é truncada em 63 tokens e recebe um token final para classificação.

Para inspecionar o experimento, veja [treino](../ai/training.json), [validação](../ai/validation-result.json) e [erros de teste](../ai/evaluation.json). As entradas originais estão em [prompts](../ai/prompts.json), [variações](../ai/variations.json), [validação](../ai/validation.json) e [teste](../ai/holdout.json).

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

Após a preparação, o treino e a inferência funcionam sem rede. Se já houver um `ai/adapter` treinado, pule o treino e execute a avaliação. O comando de treino impede a sobrescrita desse diretório. Para outra rodada, preserve o adaptador anterior e os relatórios em um diretório de experimento separado. A semente fixa auxilia na reprodução e a precisão pode variar conforme o hardware.

```powershell
& $py ai/model.py train
& $py ai/model.py evaluate
& $py ai/smoke.py
```

O aviso inicial sobre `score.weight` ocorre ao carregar a base sem cabeça de classificação. A próxima etapa treina ou restaura essa camada junto com o adaptador. O teste de protocolo exige seis classificações específicas e o descarte de três entradas inválidas.

## Operação

Com `.cache/ml`, `.cache/qwen` e `ai/adapter` presentes, [router.ts](../server/router.ts) inicia o processo sob demanda. Pesos e adaptador ficam fora do pacote de código. A opção `EDY_MODEL=off` desabilita o modelo. O adaptador usa entrada e saída UTF-8 com uma linha JSON por consulta. Uma entrada válida tem a forma `{"id":1,"text":"Como está minha entrega?"}`. A saída tem os campos `id`, `area` e `confidence`. Mensagens técnicas vão para stderr.

No teste local pelo roteador Node, a primeira consulta levou 11,7 s com carregamento e as cinco seguintes levaram de 35 a 39 ms cada. Esse ensaio curto mediu o processo local em série. Não mede a API completa, desempenho sob carga nem tempo garantido de resposta.

Uma próxima rodada deve incluir consultas de vendas e integração com linguagem ambígua, pedidos fora do escopo e verificações por perfil. Use dados revisados e anonimizados, preserve um conjunto inédito por rodada e mantenha ações de escrita sob controle da aplicação.
