import {
  cpSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const arg = process.argv[2];
assert(
  ["site", "dist"].includes(arg),
  "Use node totvs/mount.mjs dist ou site após compilar os dois pacotes.",
);
const out = resolve(here, "..", arg);
const destination = resolve(out, "protheus");
assert(
  !lstatSync(out).isSymbolicLink() && existsSync(resolve(out, "index.html")),
  "Destino inválido.",
);
assert(
  !existsSync(destination),
  "Faça uma nova compilação limpa do host antes de copiar o inspetor.",
);
const source = resolve(here, "dist", "browser");
for (const item of readdirSync(source, {
  recursive: true,
  withFileTypes: true,
})) {
  assert(
    item.isDirectory()
      ? item.name === "media"
      : item.isFile() &&
          /^(?:index\.html|[\w.-]+\.(?:js|css|woff2))$/.test(item.name),
    "Arquivo inesperado no pacote Angular.",
  );
}
cpSync(source, destination, {
  recursive: true,
  errorOnExist: true,
  force: false,
});
const licenses = readFileSync(
  resolve(here, "dist", "3rdpartylicenses.txt"),
  "utf8",
);
const page = resolve(destination, "index.html");
const html = readFileSync(page, "utf8").replace(
  "<head>",
  "<head>\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'\">",
);
writeFileSync(
  page,
  html + "\n<!--\n" + licenses.replaceAll("--", "- -") + "\n-->\n",
);
console.log("Inspetor disponível em /protheus/index.html");
