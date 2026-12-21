# Assistente local da EDY Suite

O [assistente de operações](assistente.md) usa comandos explícitos para localizar registros e preparar ações. Quando as regras de consulta não identificam a área, a instalação local pode consultar um classificador. Por exemplo, para “O que está em rota para Fortaleza?”, o modelo sugere Logística e a API busca as remessas para aquela cidade. A API verifica o perfil antes da consulta. A fila exige confirmação para alterar documentos.

O processo Python recebe a frase e um identificador de correlação. Ele escolhe uma de nove áreas. Não consulta o banco, não redige respostas abertas e não aprende com o uso. O modo público no navegador usa as regras da aplicação. A inferência com [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct) e [LoRA](https://huggingface.co/docs/peft/en/package_reference/lora) depende do serviço local e dos pesos instalados.

## Medições da versão 0.4.0

O adaptador composto acertou três perguntas a mais no teste histórico e uma a menos na amostra final. As pontuações medem apenas a primeira área prevista. A qualidade da resposta e a execução das tarefas dependem também da busca, das permissões e dos comandos disponíveis.

| Conjunto                                   | 0.3.0 | Novo treino isolado | 0.4.0 composta |
| ------------------------------------------ | ----: | ------------------: | -------------: |
| [Validação](../ai/validation-result.json)  | 83/90 |               86/90 |          85/90 |
| [Histórico](../ai/evaluation.json)         | 81/90 |               81/90 |          84/90 |
| [Segunda amostra](../ai/field-result.json) | 42/45 |               40/45 |          44/45 |
| [Piloto](../ai/pilot-result.json)          | 79/90 |               78/90 |          80/90 |
| [Amostra final](../ai/release-result.json) | 47/54 |         Sem medição |          46/54 |

| Área            | Chave    | Histórico 0.3.0 | Histórico 0.4.0 | Final 0.3.0 | Final 0.4.0 |
| --------------- | -------- | --------------: | --------------: | ----------: | ----------: |
| Comercial e CRM | sales    |            7/10 |            7/10 |         3/6 |         2/6 |
| Warehouse       | wms      |            9/10 |           10/10 |         5/6 |         6/6 |
| Logística       | tms      |            8/10 |            9/10 |         4/6 |         4/6 |
| Fiscal          | fiscal   |            9/10 |           10/10 |         6/6 |         6/6 |
| Protheus Lab    | lab      |            9/10 |            8/10 |         6/6 |         6/6 |
| Intelligence    | bi       |           10/10 |           10/10 |         6/6 |         6/6 |
| Connect         | connect  |            9/10 |           10/10 |         6/6 |         5/6 |
| Flow            | flow     |           10/10 |           10/10 |         5/6 |         5/6 |
| Help Desk       | helpdesk |           10/10 |           10/10 |         6/6 |         6/6 |

Em Logística, o ganho histórico não se repetiu na amostra final. O adaptador ainda confunde consultas sobre a posição de uma carga com o armazém. Na amostra final, quatro dos oito erros foram no Comercial, incluindo dúvidas sobre o carrinho e o histórico de compra de clientes. No histórico, o Protheus Lab perdeu um acerto. Veja a [comparação completa](../ai/comparison.json).

Essas perguntas sintéticas foram escritas para o projeto. Os resultados do histórico, da segunda amostra e do piloto estavam disponíveis durante a comparação de candidatos. A [amostra final](../ai/release-check.json) foi avaliada separadamente, com apenas seis perguntas por área. Nenhum desses resultados garante melhora em empresas reais. A escolha entre nove classes sempre devolve uma candidata, inclusive para assuntos fora de escopo. A pontuação de confiança não é uma garantia de acerto.

## Como o adaptador foi produzido

O [treino](../ai/model.py) usa as [perguntas originais](../ai/prompts.json), [variações](../ai/variations.json), [operações](../ai/operations.json) e [156 perguntas contextuais](../ai/contexts.json). A versão anterior usava os três primeiros conjuntos. O novo treino passou de 720 para 876 entradas antes das variações automáticas e de 1.755 para 2.067 após a expansão. A entrada admite até 63 tokens de texto e uma posição final.

Cada ajuste treina 548.736 parâmetros com LoRA em `q_proj` e `v_proj`, posto 8, alpha 16, dropout 0,05 e a camada de classificação `score`. Com semente 741, lote 16 e AdamW a uma taxa máxima de 0,00035, o candidato completou cinco épocas em 650 passos. O [registro do treino](../ai/training.json) informa 84,84 segundos na RTX 3060 Ti em BF16. Um ensaio separado com suavização dos rótulos acertou 82/90 na validação.

A seleção exige seis acertos de [protocolo](../ai/smoke.py) e mais duas consultas de operação com confiança mínima de 0,72. A terceira época do novo ajuste obteve 86/90 na validação. Em caso de empate, o treino prioriza Logística, o resultado da área mais fraca e a menor entropia cruzada, nessa ordem. A referência anterior usa apenas acertos e menor entropia cruzada.

A [composição](../ai/compose.py) combina a referência 0.3.0 e o novo ajuste em proporções iguais. A concatenação das matrizes LoRA eleva o posto a 16 e mantém alpha em 16. A camada de classificação é a média das duas originais. O resultado é um adaptador único com 1.089.408 parâmetros. Sua validação recarregou o arquivo final e reproduziu os cinco relatórios acima, incluindo as listas de erros.

O script verifica repetições entre treino, [validação](../ai/validation.json), [histórico](../ai/holdout.json), [segunda amostra](../ai/field-check.json), [piloto](../ai/pilot-check.json), amostra final e oito verificações operacionais. A comparação ignora caixa, pontuação, espaços e acentos. Perguntas de sentido parecido ainda podem ocorrer. Uma frase do histórico também aparece no [teste de API](../tests/model.mjs) e fica fora das oito verificações de seleção.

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

Após preparar o ambiente, a inferência e o treino funcionam sem rede. Extraia `EDY-Suite-LoRA-0.4.0.zip` na raiz de uma instalação sem adaptador para obter `ai/adapter`. Preserve os pesos da versão anterior antes de trocar o diretório e reinicie o serviço que usa o modelo.

O SHA-256 de `ai/adapter/adapter_model.safetensors` é `dd62c056ac8bd16701584d74fc4061a2683239d1d8cfe9e3971d49788b807e24`. O arquivo `composition.json` do pacote registra também os hashes dos ajustes de origem.

```powershell
Get-FileHash ai/adapter/adapter_model.safetensors -Algorithm SHA256
& $py ai/smoke.py
npm.cmd run test:model
```

Para reproduzir a composição sem substituir pesos ativos, use nomes ainda livres em `.cache`. O primeiro treino recria a referência. O segundo incorpora as perguntas contextuais. O script de composição exige um destino novo. O hardware e a versão das bibliotecas podem influenciar a reprodução numérica.

```powershell
& $py ai/model.py reference anterior-03
& $py ai/model.py train candidato-04
& $py ai/compose.py .cache/anterior-03/adapter .cache/candidato-04/adapter .cache/composto-04/adapter
& $py ai/model.py validate composto-04
& $py ai/smoke.py composto-04
& $py ai/model.py evaluate composto-04
```

A avaliação grava os cinco relatórios em `.cache/composto-04`. Executar `evaluate` sem o nome do experimento substitui os relatórios em `ai/`. O aviso de inicialização de `score.weight` pode aparecer ao abrir a base. A camada de classificação é restaurada ao carregar o adaptador.

## Operação e limites

Com `.cache/ml`, `.cache/qwen` e `ai/adapter` presentes, o [roteador](../server/router.ts) inicia o processo sob demanda. Use `EDY_MODEL=off` para desativar a inferência. A comunicação usa uma linha JSON por consulta em UTF-8. A entrada `{"id":1,"text":"Como está minha entrega?"}` recebe uma resposta com `id`, `area` e `confidence`. Mensagens técnicas vão para stderr. A API usa o limiar de 0,72 antes de aceitar a classificação.

O protocolo acertou as seis perguntas e descartou três entradas inválidas. Na verificação da API com SQLite em memória e o adaptador publicado, a primeira consulta levou 6.341 ms com o carregamento. As duas seguintes levaram 49 e 46 ms. As três usaram o modelo e devolveram os registros esperados. Esse ensaio curto não mede desempenho sob carga.
