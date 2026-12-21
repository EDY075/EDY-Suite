# Ambiente local e recuperação

O repositório precisa de Node 24, npm, Docker com contêineres Linux e Docker Compose com suporte a `--wait` e `start_interval`. Use o contexto Docker da máquina local e execute os comandos na raiz da suíte.

## Subir e conferir

```sh
npm ci
npm ci --prefix totvs
npm run stack:up
docker compose ps
```

Abra [a instalação autenticada](http://127.0.0.1:3411) e use a chave individual correspondente ao perfil em `secrets/users.json`. O script cria o arquivo com nove registros de demonstração apenas na primeira execução. As chaves ficam em texto simples no computador. Restrinja a pasta ao proprietário, inclusive pelas permissões do Windows. O Git e o contexto da imagem ignoram as credenciais.

| Perfil                       | Acesso                                                                    |
| ---------------------------- | ------------------------------------------------------------------------- |
| admin                        | Todas as áreas                                                            |
| viewer                       | Leitura de pedidos, grupos, Indústria, Warehouse, Logística, Fiscal e Intelligence |
| sales, lab, fiscal, wms, tms | Central e respectivo módulo. Vendas e Logística também acessam grupos. Veja [todos os perfis](controles-v1.md). |
| manager, finance | Central e alçadas específicas de gestão e financeiro no Flow |

O arquivo admite múltiplas pessoas do mesmo perfil. Cada conta local precisa de `id` e `token` únicos. O campo opcional `tenant` designa a empresa. Confira os [controles e a migração](seguranca.md). Gere o token individual com 32 bytes aleatórios em base64url. A aplicação carrega as chaves na inicialização. Para aplicar uma troca de chaves, use `npm run stack:stop` e `npm run stack:up`. Se o editor substituir o arquivo inteiro e a montagem continuar apontando para a versão antiga, recrie o contêiner pelo Compose preservando o volume.

O serviço confere o SQLite em `GET /health`. O script de inicialização também espera HTTP 401 de `GET /api/session` sem credencial. O Compose limita a porta à interface local. A aplicação roda como usuário sem privilégios com sistema de arquivos somente leitura, exceto o volume de dados. O processo usa HTTP local e chaves individuais. Para um ambiente privado, configure a [identidade](identity.md), a custódia de segredos, o [proxy HTTPS e o cofre](recovery.md).

| Instalação            | Início                                        | Banco                        | Finalidade                          |
| --------------------- | --------------------------------------------- | ---------------------------- | ----------------------------------- |
| Autenticada em Docker | `npm run stack:up`                            | `suite_store` em `/srv/data` | Cenário fictício por perfil em 3411 |
| Demonstração local    | `npm run build` e `npm run demo`              | `data/demo.db`               | Demonstração sem login em 3410      |
| Privada em Node       | `npm run build` e `npm start` com credenciais | `data/suite.db`              | Base inicial vazia em 3411          |

Escolha apenas uma instalação por porta. O ambiente do Compose define `EDY_SANDBOX=1` e inclui os exemplos uma única vez. O SQLite registra o perfil e recusa abrir o banco em outro modo. A imagem empacota a aplicação com as dependências de execução. Pesos, ambiente Python e adaptador ficam fora da imagem. O Assistente usa busca local por regras nesse ambiente. O acesso direto aos ambientes locais de Connect e Flow fica na demonstração.

Use `npm run stack:stop` para parar o serviço preservando o volume. Repita `npm run stack:up` após modificar o código para recompilar a imagem.

## Cópias locais

| Comando                       | Origem                                            |
| ----------------------------- | ------------------------------------------------- |
| `npm run backup`              | Sandbox em Docker com o serviço ativo             |
| `npm run backup -- --demo`    | Demonstração local já iniciada pelo menos uma vez |
| `npm run backup -- --private` | Instalação privada em Node                        |

A API de backup de `node:sqlite` lê o banco em modo de leitura e inclui as transações confirmadas durante a captura consistente do SQLite. No Docker, um arquivo transitório no volume passa ao host por fluxo binário. A cópia em `data/backups` recebe o nome definitivo com perfil e horário UTC somente depois de `integrity_check`, `foreign_key_check` e confirmação do perfil. Nunca copie apenas o arquivo principal de um banco em uso com WAL ativo.

Para ensaiar a restauração, copie o backup para uma pasta de dados vazia em instalação separada da mesma versão. No perfil `sandbox`, use `data/suite.db`, defina `EDY_SANDBOX=1`, configure chaves de teste isoladas por `EDY_USERS` e escolha outra porta em `PORT`. Para o perfil `private`, mantenha `EDY_SANDBOX` desativado. No perfil `demo`, use `data/demo.db` e `npm run demo`. Confira o login, os pedidos, os saldos e as tarefas antes de planejar a substituição de um banco. Preserve o original e seus arquivos auxiliares.

Essas cópias não incluem credenciais e permanecem sem criptografia no computador. O backup simples recusa múltiplas empresas. Nesse caso use o [cofre cifrado](recovery.md) com o diretório de armazenamento externo montado. Valide a retenção e agende ensaios de recuperação.

A base principal conserva o cadastro dos arquivos de empresas já abertos. A falta de uma dessas bases bloqueia a retomada e a geração de um novo lote. Veja a [sequência de atualização](seguranca.md).

## Verificação contínua

O fluxo em `.github/workflows/ci.yml` usa Node 24 no Ubuntu para instalar o Chromium do Playwright, executar `npm run verify`, construir o ambiente autenticado e verificar uma cópia do banco. A integração opcional com o projeto vizinho roda separadamente em `npm run connect`. O fluxo não publica imagens, arquivos ou aplicações.

Nesta instalação local, o serviço devolveu HTTP 401 sem chave e aceitou as sete chaves individuais. Uma cópia do volume foi aberta em instância isolada da aplicação, com 12 pedidos no painel. O disparo do fluxo remoto depende da publicação do repositório.
