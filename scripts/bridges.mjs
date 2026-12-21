import { mkdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import Fastify from "fastify";
import serve from "@fastify/static";
import { chromium } from "playwright";
import { stringify } from "csv-stringify/sync";
import { buildApp } from "../server/app.ts";
const app = await buildApp({ demo: true });
const root = resolve(".cache/bridges");
mkdirSync(root, { recursive: true });
const edy = Fastify();
let b;
const send = async (path, payload) => {
  const res = await app.inject({
    url: "/api/" + path,
    method: "POST",
    payload,
    headers: { "idempotency-key": randomUUID() },
  });
  assert.equal(res.statusCode, 200, res.body.slice(0, 150));
  return res.json();
};
try {
  const source = readFileSync("../EDY-CRM-Public/backend/ed_store.py", "utf8");
  const fields = source.match(/^CAMPOS\s*=\s*(\[[^\]]+\])/m)?.[1];
  assert.ok(fields);
  const columns = JSON.parse(fields.replaceAll("'", '"'));
  assert.ok(columns.includes("nome") && columns.includes("cidade"));
  const csv = stringify(
    [
      {
        nome: "Empresa, demonstração",
        cidade: "São Luís",
        uf: "MA",
        email: "contato@example.invalid",
      },
    ],
    { columns, header: true, bom: true, record_delimiter: "windows" },
  );
  const imported = await send("sales/import", { csv });
  assert.equal(imported.added, 1);
  const clients = (await app.inject("/api/sales/list")).json().clients;
  assert.deepEqual(
    clients.find((c) => c.city === "São Luís"),
    { name: "Empresa, demonstração", city: "São Luís" },
  );
  console.log(
    "CRM · cabeçalho da origem e valores sintéticos ·",
    columns.length,
    "colunas lidas · 2 preservadas",
  );
  const moduleFile = resolve(
    "../EDY-HelpDesk/apps/api/src/modules/integrations/analytics-export.ts",
  );
  const { createAnalyticsIntegrationExport } = await import(
    pathToFileURL(moduleFile).href
  );
  const fake = {
    ticket: {
      findMany: async () =>
        ["New", "Closed"].map((status, i) => ({
          status,
          priority: "Critical",
          ticketNumber: "HD-" + i,
          category: { code: "Operacao" },
          createdAt: new Date(),
        })),
    },
  };
  const out = await createAnalyticsIntegrationExport(fake, root, "Tickets");
  const help = await send("bi/import", {
    source: "helpdesk",
    version: 0,
    content: readFileSync(join(root, out.fileName), "utf8"),
  });
  assert.equal(help.total, 2);
  console.log(
    "Help Desk · exportador original ·",
    help.total,
    "chamados sintéticos",
  );
  await edy.register(serve, {
    root: resolve("../EDY-Enterprise/release/dist-public"),
  });
  const base = await edy.listen({ port: 0, host: "127.0.0.1" });
  b = await chromium.launch({ channel: "chrome" });
  const p = await b.newPage({
    locale: "pt-BR",
    viewport: { width: 1440, height: 900 },
  });
  p.setDefaultTimeout(7500);
  await p.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(base + "/")
      ? route.continue()
      : route.abort(),
  );
  await p.goto(base);
  await p.selectOption("select[name=user]", "gestor");
  await p.getByText("Entrar na demonstração").click();
  await p.locator('aside a[href="#reports"]').click();
  await p.getByLabel("Relatório", { exact: true }).selectOption("vendas");
  const wait = p.waitForEvent("download");
  await p.getByRole("button", { name: "CSV", exact: true }).click();
  const file = await wait;
  assert.match(file.suggestedFilename(), /-vendas\.csv$/);
  const content = readFileSync(await file.path(), "utf8");
  const erp = await send("bi/import", {
    source: "enterprise",
    version: 0,
    content,
  });
  assert.ok(erp.total > 0);
  const feeds = (await app.inject("/api/bi/summary?days=7")).json().feeds;
  assert.equal(feeds.enterprise.total, erp.total);
  assert.equal(feeds.helpdesk.critical, 1);
  console.log(
    "Enterprise · CSV original da demonstração pública local ·",
    erp.total,
    "vendas importadas",
  );
} finally {
  await b?.close();
  await edy.close();
  await app.close();
}
