import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";

export const compose = (args, capture = false) =>
  execFileSync(
    "docker",
    ["compose", "-p", "edy-v1", "-f", "compose.yaml", ...args],
    {
      encoding: "utf8",
      stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    },
  );
export const secret = (name) => readFileSync(".cache/" + name, "utf8").trim();
// O diretório pai privado protege os arquivos que precisam de leitura por UIDs distintos nos contêineres.
const write = (name, data) =>
  writeFileSync(".cache/" + name, data, { mode: 0o644 });
export function prepare() {
  mkdirSync(".cache", { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") chmodSync(".cache", 0o700);
  mkdirSync(".cache/terraform", { recursive: true, mode: 0o700 });
  for (const name of [
    "root",
    "database",
    "cache",
    "broker",
    "client",
    "grafana",
  ]) {
    if (!existsSync(".cache/" + name))
      write(name, randomBytes(32).toString("hex"));
    if (!/^[a-f0-9]{64}$/.test(secret(name)))
      throw new Error("Segredo local inválido.");
  }
  write(
    "redis.conf",
    'bind 0.0.0.0\nmaxmemory 32mb\nmaxmemory-policy allkeys-lru\nsave ""\nrequirepass ' +
      secret("cache") +
      "\n",
  );
  write(
    "broker.conf",
    "default_user = edy\ndefault_pass = " +
      secret("broker") +
      "\nvm_memory_high_watermark.absolute = 320MiB\n",
  );
  write(
    "edy-realm.json",
    JSON.stringify({
      realm: "edy",
      enabled: true,
      sslRequired: "none",
      accessTokenLifespan: 180,
      registrationAllowed: false,
      clients: [
        {
          clientId: "suite",
          enabled: true,
          protocol: "openid-connect",
          publicClient: false,
          serviceAccountsEnabled: true,
          standardFlowEnabled: false,
          directAccessGrantsEnabled: false,
          implicitFlowEnabled: false,
          secret: secret("client"),
          protocolMappers: [
            {
              name: "bridge-audience",
              protocol: "openid-connect",
              protocolMapper: "oidc-audience-mapper",
              config: {
                "included.custom.audience": "edy-bridge",
                "access.token.claim": "true",
                "id.token.claim": "false",
              },
            },
          ],
        },
      ],
      users: [
        {
          username: "service-account-suite",
          enabled: true,
          serviceAccountClientId: "suite",
        },
      ],
    }),
  );
  const tf = (...args) =>
    compose(["run", "--rm", "-T", "--no-deps", "terraform", ...args], true);
  tf("fmt", "-check");
  tf("validate", "-no-color");
  tf(
    "apply",
    "-auto-approve",
    "-input=false",
    "-state=/state/edy.tfstate",
    "-no-color",
  );
  const dashboard = JSON.parse(
    tf("output", "-state=/state/edy.tfstate", "-json", "dashboard"),
  );
  write("dashboard.json", JSON.stringify(dashboard));
  compose(["config", "--quiet"]);
}
