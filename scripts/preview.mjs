import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../site/", import.meta.url));
const types = {
  ".js": "text/javascript",
  ".html": "text/html; charset=utf-8",
  ".xml": "application/xml",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};
const files = new Map();
for (const entry of readdirSync(root, {
  recursive: true,
  withFileTypes: true,
})) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const url = "/" + relative(root, path).replaceAll("\\", "/");
  const type = types[extname(entry.name)];
  if (
    type &&
    /^\/(?:index\.html|edy\.svg|exemplo-nfe\.xml|(?:assets|protheus(?:\/media)?)\/[\w.-]+\.(?:html|js|css|wasm|woff2))$/.test(
      url,
    )
  )
    files.set(url, { type, body: readFileSync(path) });
}
if (!files.has("/index.html") || !files.has("/protheus/index.html"))
  throw Error("Compile a demonstração completa antes de iniciar.");
const port = 3420;
const host = "127.0.0.1";
const policy = readFileSync(join(root, "_headers"), "utf8").match(
  /Content-Security-Policy: ([^\r\n]+)/,
)?.[1];
if (!policy) throw Error("Política da demonstração ausente.");
const server = createServer((req, res) => {
  res.setHeader("Content-Security-Policy", policy);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  if (
    req.headers.host !== host + ":" + port ||
    !["GET", "HEAD"].includes(req.method)
  ) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url.split("?")[0];
  const item = files.get(
    path === "/"
      ? "/index.html"
      : path === "/protheus/"
        ? "/protheus/index.html"
        : path,
  );
  if (!item) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": item.type,
    "Content-Length": item.body.length,
  });
  res.end(req.method === "HEAD" ? undefined : item.body);
});
server.on("error", (e) => {
  console.error(
    e.code === "EADDRINUSE"
      ? "A porta 3420 já está em uso. Verifique a prévia aberta."
      : "Falha ao abrir a prévia.",
  );
  process.exitCode = 1;
});
server.listen(port, host, () =>
  console.log("Abra http://127.0.0.1:3420/ no navegador. Encerre com Ctrl+C."),
);
