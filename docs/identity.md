# Identidade e sessões

A instalação protegida suporta login local com chave individual, segundo fator TOTP e login corporativo com OpenID Connect. A demonstração aberta é independente e continua sem autenticação. O navegador usa um cookie de sessão. O servidor define usuário, perfil e empresa a partir da lista de contas.

## Configuração

| Variável            | Finalidade                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `EDY_USERS`         | Arquivo JSON da lista de contas. O padrão de execução direta é `secrets/users.json`.                                                                                           |
| `EDY_ENFORCE_MFA=1` | Recusa a inicialização se alguma conta local estiver sem segundo fator.                                                                                                        |
| `EDY_ORIGIN`        | Origem HTTPS exata, incluindo porta quando aplicável e sem barra final. Exige MFA em todas as contas e ativa cookies Secure. A terminação TLS deve encaminhar o host original. |
| `EDY_OIDC_FILE`     | Arquivo JSON protegido com parâmetros do provedor. Requer `EDY_ORIGIN` e o mesmo domínio na URL de retorno.                                                                    |

As configurações são carregadas na inicialização em [start.ts](../server/start.ts). Os exemplos com variáveis de ambiente aplicam-se à execução direta por Node. Em um contêiner, monte os segredos em arquivos somente leitura e transmita os respectivos caminhos internos. Use volume e listas de contas próprios para cada ambiente. Nunca exponha a demonstração local à internet.

## Ensaio de MFA local

Com dependências instaladas e o build pronto, abra o PowerShell na raiz de uma cópia de teste com pasta de dados própria.

```powershell
node scripts/identity.mjs operador piloto.json viewer filial1
$env:EDY_USERS = "secrets/piloto.json"
$env:EDY_ENFORCE_MFA = "1"
$env:EDY_SANDBOX = "1"
$env:PORT = "3421"
npm start
```

O [provisionador](../scripts/identity.mjs) cria uma lista com uma conta nova. Recusa substituir arquivos existentes e não imprime a chave nem o segredo TOTP. O script aceita os parâmetros identificador, arquivo novo, perfil e empresa. O perfil padrão é `viewer`. Quando omitida, a empresa usa o banco padrão.

Para entrar no ensaio, abra [o ambiente de teste](http://127.0.0.1:3421). O responsável pelo cadastro deve provisionar a chave do campo `token` no gerenciador de credenciais e configurar o aplicativo autenticador com o segredo `totp` por canal separado. Use o modo baseado em tempo, SHA-1, 6 dígitos e período de 30 segundos. O segredo é Base32 sem preenchimento, com 32 caracteres. O formulário recebe a chave individual e o código temporário de seis dígitos, nunca o segredo Base32.

Os arquivos locais reúnem os dois fatores em texto simples para o operador. Restrinja as ACLs da pasta ao responsável e ao processo de serviço. O modo POSIX solicitado pelo script não configura as ACLs do Windows. Em implantação corporativa, prefira segredos gerenciados com acesso auditado ou autenticação federada. Não distribua o arquivo de contas aos usuários.

A lista exige IDs únicos. Cada conta combina `id`, `name`, `role`, `tenant` opcional e um único método de autenticação. Contas locais têm `token` e opcionalmente `totp`. O acesso via Bearer simples é exclusivo das contas locais sem segundo fator em modo compatível. Ao habilitar a política obrigatória, converta essas contas antes de iniciar o serviço.

O [otplib](https://otplib.yeojz.dev/guide/getting-started) verifica o código com uma tolerância de cinco segundos para trás. Sincronize os relógios do servidor e do dispositivo. O maior passo aceito por conta fica persistido em `identity_totp` no banco primário. A atualização condicional evita que duas solicitações aceitem o mesmo passo, inclusive após reinício. Segue a regra de uso único da [RFC 6238](https://datatracker.ietf.org/doc/html/rfc6238#section-5.2). Ao restaurar um backup, preserve o banco primário correspondente e aguarde a expiração de códigos que possam ter sido usados desde a cópia.

## Login corporativo

1. Registre um cliente confidencial no provedor aprovado, com fluxo de código, PKCE S256, escopo `openid`, ID token assinado e autenticação do cliente via `client_secret_post`. O provedor precisa fornecer descoberta OIDC, endpoint de autorização, troca de código e JWKS por HTTPS.
2. Cadastre a URL exata de retorno no caminho `/api/auth/callback`. Defina a origem correspondente em `EDY_ORIGIN`. Proteja os registros do proxy contra captura de cookies, credenciais e parâmetros da URL de retorno.
3. Configure o arquivo de `EDY_OIDC_FILE` com os campos abaixo. Os endereços são exemplos reservados e o segredo é um marcador. Injete o valor real pelo mecanismo de segredos do ambiente.
4. Cadastre previamente o par `issuer` e `sub` de cada usuário na lista de contas. Obtenha o identificador estável do provedor. O mapeamento não usa e-mail nem atribui perfis enviados pelo navegador.
5. Confirme com a equipe de identidade que o provedor declara `amr` contendo `mfa` ou um valor de `acr` explicitamente aceito como segundo fator. Omita a lista `acr` se utilizar somente o primeiro método. Não cadastre níveis de autenticação simples.

```json
{
  "issuer": "https://id.example.invalid",
  "clientId": "edy-suite",
  "clientSecret": "SUBSTITUIR_NO_COFRE",
  "redirectUri": "https://suite.example.invalid/api/auth/callback",
  "acr": ["urn:exemplo:mfa"]
}
```

Uma conta corporativa na lista de `EDY_USERS` pode ter este formato.

```json
[
  {
    "id": "operador",
    "name": "Operador de demonstração",
    "role": "viewer",
    "tenant": "filial1",
    "oidc": {
      "issuer": "https://id.example.invalid",
      "sub": "id-estavel-no-provedor"
    }
  }
]
```

O servidor mantém o estado, o nonce e o verificador PKCE por cinco minutos, vinculados a um cookie transitório SameSite=Lax de uso único. O [cliente OIDC](https://github.com/panva/openid-client/blob/main/docs/functions/authorizationCodeGrant.md) processa o retorno. A Suite habilita [verificação de assinaturas](https://github.com/panva/openid-client/blob/main/docs/functions/enableNonRepudiationChecks.md) e exige os sinais de MFA e o vínculo local. Os tokens do provedor não são gravados no navegador.

## Operação e revisão

| Rota                     | Comportamento                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/auth/options`  | Informa se existem opções de OIDC e TOTP.                                                                                      |
| `POST /api/auth/login`   | Recebe JSON com `token` e `code` quando aplicável, emite cookie HttpOnly e devolve somente o perfil público.                   |
| `GET /api/auth/start`    | Inicia o redirecionamento, se houver provedor configurado.                                                                     |
| `GET /api/auth/callback` | Valida a resposta do provedor e abre uma sessão local ou indica recusa.                                                        |
| `GET /api/session`       | Recupera o perfil da sessão atual.                                                                                             |
| `POST /api/auth/logout`  | Recebe JSON vazio, revoga a sessão no processo e remove os cookies locais. A sessão do provedor permanece sob controle do IdP. |

O cookie de sessão é HttpOnly, SameSite=Strict e vence em até 30 minutos. O servidor também exige atividade dentro de 15 minutos. O login renova o identificador e revoga a sessão anterior daquele navegador. O modo seguro usa o prefixo `__Host-`, o atributo Secure e o caminho raiz. Consulte as [recomendações de gerenciamento de sessões da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Para revogar uma conta ou trocar seus fatores, substitua a entrada no arquivo protegido e reinicie o serviço. A reinicialização encerra as sessões em memória. O limite por processo é de 2.048 sessões e 256 fluxos federados pendentes. A implementação atual atende uma instância. Para várias réplicas, a coordenação do estado, da revogação e dos contadores precisa ser compartilhada.

Execute `node --test tests/identity.test.ts`. Os testes usam credenciais temporárias e simulam a resposta assinada de um provedor sem tráfego de rede. Conferem login, expiração, logout, rotação, uso único, emissor, estado, nonce, MFA, mapeamento e provisionamento. Ainda é necessário homologar o fluxo com o IdP e o proxy HTTPS escolhidos antes de liberar credenciais reais.
