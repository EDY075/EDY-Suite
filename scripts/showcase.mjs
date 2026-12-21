import { writeFileSync, readFileSync, readdirSync } from "node:fs";
const policy =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
const html = readFileSync("site/index.html", "utf8").replace(
  "<head>",
  '<head>\n<meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="referrer" content="no-referrer"><meta name="description" content="Simule uma venda no ecossistema EDY, da proposta ao recebimento.">',
);
writeFileSync("site/index.html", html);
writeFileSync(
  "site/_headers",
  `/*
  Content-Security-Policy: ${policy}; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`,
);
for (const f of readdirSync("site", { recursive: true, withFileTypes: true })) {
  if (
    f.isFile() &&
    !/^(?:index\.html|edy\.svg|exemplo-nfe\.xml|_headers|[\w.-]+\.(?:wasm|woff2|js|css))$/.test(
      f.name,
    )
  )
    throw Error("Arquivo fora do escopo da demonstração");
}
