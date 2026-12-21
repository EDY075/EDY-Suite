# Recuperação por empresa e publicação com HTTPS

Esta camada é opcional. O ambiente padrão continua em loopback. A validação usou dados sintéticos, caminhos temporários e contêineres isolados. A emissão pública de certificados, o domínio, o provedor de identidade e o destino externo ainda dependem dos responsáveis pela implantação.

## Cópia protegida

O [processo](../scripts/vault.mjs) usa a [API de backup online do SQLite no Node 24](https://nodejs.org/docs/latest-v24.x/api/sqlite.html#sqlitebackupsourcedb-path-options) para incluir as gravações confirmadas em WAL. Cada arquivo tem um instante de captura próprio. Para tirar uma fotografia simultânea de todas as empresas, suspenda as escritas durante a coleta.

O arquivo `suite.db` é obrigatório tanto na captura quanto na recuperação. Corresponde à empresa `default`. O cofre exige um perfil único para todas as empresas e verifica `PRAGMA user_version` em cada banco. Esta versão aceita 0, 1 e 2. Cada `suite-<empresa>.db` precisa do identificador correspondente em `settings.tenant`. Uma base anterior sem identificador só é aceita em `suite.db`, nas versões 0 ou 1. O utilitário antigo `npm run backup` conserva o suporte à empresa única da versão 0.1. Quando encontra outras empresas, ele interrompe a captura e orienta a usar `npm run vault`. No Docker, ative o serviço de cópia para acessar o volume das empresas. A validação exige o perfil `private` ou `sandbox`, a existência da tabela de pedidos, integridade do SQLite e ausência de violações de chaves estrangeiras. A cópia aberta `demo.db` é tratada separadamente em [infraestrutura local](infra.md).

1. Disponibilize uma pasta **já montada** em armazenamento separado. Confirme que está no volume esperado e que há espaço, controle de acesso e retenção. Use um diretório por instalação e por geração da chave. O utilitário rejeita caminhos sobrepostos à origem. Não detecta por conta própria se duas pastas distintas compartilham o mesmo disco físico.
2. Reserve um local privado para o arquivo binário de chave e outro para temporários. Durante a operação há cópias locais em claro no diretório temporário. Restrinja as permissões, inclusive no Windows. No contêiner o diretório de trabalho é um tmpfs. Dimensione-o para comportar a soma das bases e a folga operacional.
3. Com Node.js 24, configure o ambiente **somente do processo**. Os valores abaixo são ilustrativos. O arquivo de chave precisa ser legível pelo processo e inacessível para leitores do backup.

```sh
export EDY_DATA_DIR=/srv/edy/data
export EDY_VAULT_DIR=/mnt/cofre/edy/lote-a
export EDY_VAULT_KEY_FILE=/run/segredos/edy-vault-a.key
export EDY_VAULT_SCRATCH=/var/tmp/edy-privado
export EDY_VAULT_INTERVAL_MIN=360

# Apenas para uma instalação nova, com cópia independente da chave.
node scripts/vault.mjs --keygen
node scripts/vault.mjs
node scripts/vault.mjs --check
```

O comando `--keygen` cria 32 bytes aleatórios com abertura exclusiva e recusa escrever na pasta do cofre. Conserve uma via em custódia separada do volume e da estação. A perda da chave inviabiliza a restauração. As credenciais de acesso à aplicação, configuração de identidade, código, modelo de IA e certificados não estão no lote SQLite. Preserve versões compatíveis separadamente.

Cada diretório `suite-v1-<instante>-<id>` reúne índice e arquivos cifrados com [AES-256-GCM da biblioteca do Node](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptocreatecipherivalgorithm-key-iv-options). Cada parte usa um vetor aleatório próprio e autentica a identidade do lote e a posição. Os nomes das empresas ficam no índice cifrado. A data, a quantidade de bases e os tamanhos permanecem observáveis. O processo decifra e reabre todas as bases antes de renomear a pasta de preparação. Em caso de interrupção, desconsidere pastas iniciadas por `.edy-tmp-`. Não renomeie um lote publicado.

## Automação e operação assistida

Para a instalação Node, execute `node scripts/vault.mjs --watch` sob supervisão do ambiente. A primeira execução é imediata e cada ciclo espera o intervalo em minutos a partir do término do anterior. O padrão é seis horas. Uma falha gera nova tentativa após um minuto. Para uma tarefa de calendário externa, invoque apenas o modo de execução única, sem sobrepor instâncias.

Para a instalação Docker, use [o serviço de cópia](../infra/compose.vault.yaml) com o mesmo projeto e os mesmos arquivos de implantação da aplicação. O serviço lê o volume `suite_store` sem permissão de escrita. O acesso externo é feito por uma pasta que o host já montou. O contêiner não recebe rede, credenciais de usuários ou o socket do Docker. A chave e o destino são montagens distintas. O volume temporário aceita `EDY_VAULT_TMP_SIZE` e tem padrão de 512 MiB. Confirme o UID do processo e permissões de montagem. Em modo WAL, a base em uso precisa dos arquivos auxiliares legíveis pelo serviço.

O parâmetro `--check` verifica a idade do último lote, autentica o índice e confere a presença e os tamanhos das partes. Um lote com mais de dois intervalos falha nessa verificação. Agende alertas de saúde e capacidade com o operador. A verificação de saúde não substitui o ensaio integral abaixo. Não há descarte automático. Para reduzir o risco de deleção das cópias, use versionamento ou retenção imutável no armazenamento escolhido.

## Ensaio e reversão

Com `EDY_VAULT_KEY_FILE` correspondente à geração do lote e área temporária segura, execute primeiro o ensaio sem destino.

```sh
node scripts/recovery.mjs "$EDY_VAULT_DIR/$LOTE"
node scripts/recovery.mjs "$EDY_VAULT_DIR/$LOTE" /srv/recuperacao/ensaio-01
```

O primeiro comando autentica cada parte, recompõe e inspeciona cada banco e remove os temporários. O segundo também materializa as bases em **pasta nova em claro**, cujo diretório pai já deve existir. Se o destino existe, a ferramenta recusa a operação. A aplicação original não é interrompida. Em ambiente de ensaio sem envio a integrações, vincule uma cópia recuperada à mesma versão do aplicativo e ao mesmo perfil de origem. Compare o número de empresas, o último pedido, o estoque, o rastreio e o total dos documentos antes de liberar tráfego.

Para reversão, congele escritas e entregas externas, preserve a versão em execução e seu volume, restaure em outro volume, inicialize a versão compatível sem tráfego público e confira as contas, os indicadores e as tarefas. Identifique documentos posteriores à cópia e recibos já aceitos antes de retomar a fila. Redirecione o tráfego apenas após a reconciliação. Em caso de divergência, mantenha a implantação anterior preservada. Registre tempos de cópia e recuperação e valide metas de perda de dados e tempo de indisponibilidade com o responsável.

Para trocar a chave, guarde a geração atual e faça um ensaio. Crie uma pasta vazia no destino, indique um novo arquivo de chave e execute `--keygen` uma única vez. Coloque uma via da nova chave em custódia, gere um lote e valide-o com `recovery.mjs`. Recrie apenas o serviço de cópia com as novas montagens. Preserve as chaves antigas enquanto houver lotes correspondentes.

## Implantação protegida

O [perfil TLS](../infra/compose.tls.yaml) separa o projeto privado do sandbox. Ele remove a publicação da porta 3411, desabilita a carga fictícia e exige MFA. Informe em `EDY_DOMAIN` um único nome DNS sob controle da organização, sem protocolo ou caminho. Defina `EDY_PRIVATE_USERS_FILE` com o caminho absoluto de um arquivo exclusivo da instalação privada. As contas precisam de TOTP ou identidade corporativa com MFA. Para SSO, inclua também [o perfil OIDC](../infra/compose.oidc.yaml) e defina `EDY_OIDC_CONFIG` para o arquivo privado de configuração. O comando abaixo inclui os dois perfis e o cofre.

```sh
docker compose -f compose.yaml -f infra/compose.tls.yaml -f infra/compose.oidc.yaml -f infra/compose.vault.yaml config --quiet
```

Antes da exposição externa, valide a [configuração mesclada do Compose](https://docs.docker.com/reference/compose-file/merge/) com suporte a `!reset`. Confira a ausência de porta de host em `suite`, o valor de `EDY_ORIGIN`, o volume de dados privado, o destino de backup montado e a prontidão das identidades. O [proxy Caddy](../infra/Caddyfile) usa 80 e 443 TCP e guarda o estado de certificados em volume próprio. A emissão e a renovação exigem as [condições para HTTPS automático](https://caddyserver.com/docs/automatic-https/), incluindo DNS correto e portas acessíveis. Depois da autorização do responsável pelo destino, o comando de ativação usa a mesma lista de arquivos com `up --build -d --wait` no lugar de `config --quiet`.

O teste do proxy usa a interface interna de loopback e verifica o encaminhamento de `/health` para a aplicação. Verifique também o certificado e o acesso por HTTPS do lado de fora, a recusa de sessões sem credencial e a entrega de eventos ao monitoramento. Troque os arquivos de identidade por versões revisadas e recrie os serviços afetados. Conserve as credenciais de recuperação fora da aplicação.

## Evidências locais

- `node --test tests/recovery.test.ts` cobre WAL, dois bancos, proteção da origem, custódia da chave, arquivo truncado, adulteração do índice e das partes, empresa divergente, falta da base principal, mistura de perfis, versão futura, compatibilidade da cópia simples, saúde e primeira execução do serviço recorrente.
- Uma execução desprovida de rede em contêiner Node 24 com usuário 1000, raiz somente leitura e dados fictícios passou pela criação da chave, backup, saúde e ensaio.
- A mesclagem dos quatro arquivos foi validada com Compose 5.6.0 e domínio reservado para teste. O [Caddyfile](../infra/Caddyfile) passou no `caddy validate` em contêiner isolado sem rede. Nenhuma porta pública foi aberta.
