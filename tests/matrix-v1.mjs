import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
const target = resolve(".cache/matrix-v1");
const copy = resolve(target, "site");
cpSync("site", copy, { recursive: true });
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
};
const server = createServer((req, res) => {
  const local = new URL(req.url, "http://127.0.0.1").pathname;
  const path = resolve(
    copy,
    "." + (local.endsWith("/") ? local + "index.html" : local),
  );
  if (
    req.method !== "GET" ||
    !path.startsWith(copy + sep) ||
    !existsSync(path) ||
    !types[extname(path)]
  ) {
    res.writeHead(404).end();
    return;
  }
  res
    .writeHead(200, { "content-type": types[extname(path)] })
    .end(readFileSync(path));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port + "/";
const b = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
const desktop = { width: 1440, height: 900 };
const ctx = await b.newContext({
  locale: "pt-BR",
  viewport: desktop,
  reducedMotion: "reduce",
});
const p = await ctx.newPage(),
  checks = [],
  failures = [],
  violations = [],
  errors = [],
  samples = [];
const btn = (name) => p.getByRole("button", { name, exact: true });
const click = async (name) => btn(name).click();
const go = async (area) => {
  await p.goto(url + "#" + area);
  await p.locator("h1").waitFor();
};
p.setDefaultTimeout(6500);
p.on("pageerror", (e) => errors.push(e.message));
ctx.on("request", (q) => {
  if (
    !q.url().startsWith("blob:") &&
    (!q.url().startsWith(url) ||
      q.url().includes("/api/") ||
      q.method() !== "GET")
  )
    errors.push(q.url());
});
const matrix = [
  [320, 568],
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [820, 1180],
  [1024, 768],
  [1024, 600],
  [1280, 720],
  [1280, 800],
  [1366, 768],
  [1440, 900],
  [1536, 864],
  [1920, 1080],
  [2560, 1440],
  [3840, 2160],
  [844, 390],
  [390, 844, 2],
  [640, 480, 2],
  ...[360, 370, 560, 660, 760, 800, 960, 1100, 1210].flatMap((w) => [
    [w - 1, 820],
    [w + 1, 820],
  ]),
];
const themes = [
  ["grafite", "Grafite"],
  ["nevoa", "Névoa"],
  ["ardosia", "Ardósia"],
];
async function theme(i) {
  const [id, title] = themes[i];
  await click("Alternar tema");
  await p
    .getByRole("group", { name: "Aparência" })
    .getByRole("button", { name: new RegExp(title) })
    .click();
  assert.equal(await p.locator("html").getAttribute("data-theme"), id);
}
async function scan(name, group = matrix) {
  const palette = await p.locator("html").getAttribute("data-theme");
  await p.evaluate(() => document.fonts.ready);
  for (const [width, height, scale = 1] of group) {
    await p.setViewportSize({ width, height });
    const issues = await p.evaluate(async (scale) => {
      document.documentElement.style.fontSize = scale * 100 + "%";
      await new Promise((r) => requestAnimationFrame(r));
      const problems = [];
      const nodes = document.querySelectorAll(
        "button,header,h1,h2,.panel,.actions,form,dialog,.inner,dt,dd,article,section,.between,.fact,.filters,.simChoices,.fxCols,.query,.simProof,.workerConfirm",
      );
      for (const el of nodes) {
        if (el.clientWidth && el.scrollWidth > el.clientWidth + 3)
          problems.push([
            el.className || el.tagName,
            el.innerText.slice(0, 36),
            el.scrollWidth - el.clientWidth,
          ]);
      }
      if (document.documentElement.scrollWidth > innerWidth + 1)
        problems.push([
          "layout",
          document.documentElement.scrollWidth - innerWidth,
        ]);
      return problems;
    }, scale);
    checks.push([name, palette, width, height, scale]);
    if (issues.length) {
      const detail = [name, palette, width, height, scale, issues.slice(0, 5)];
      console.log("ISSUE", JSON.stringify(detail));
      failures.push(detail);
    }
    if ((width === 390 && scale === 1) || width === 1440) {
      await p.screenshot({
        path: resolve(target, name + "-" + palette + "-" + width + ".png"),
      });
    }
  }
  await p.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await p.setViewportSize(desktop);
  const results = await new AxeBuilder({ page: p })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  for (const v of results.violations) {
    const entry = [
      name,
      palette,
      v.id,
      v.nodes.map((n) => [n.target, n.failureSummary]),
    ];
    console.log("AXE", JSON.stringify(entry));
    violations.push(entry);
  }
  samples.push([name, palette]);
  console.log("Conferido", name, palette, checks.length);
}
const waitText = (s) => p.getByText(s, { exact: true }).first().waitFor();
const focusPress = async (name) => {
  const button = btn(name);
  await button.focus();
  assert.ok(await button.evaluate((el) => document.activeElement === el));
  await p.keyboard.press("Enter");
};
try {
  await go("scenario");
  await waitText("Ecossistema EDY");
  assert.equal(await p.locator(".ecoGrid button").count(), 16);
  await go("exchange");
  await waitText("Solicitar compra");
  const supplier = p.getByLabel("Fornecedor", { exact: true });
  const draft = "Fornecedor" + "Industrial".repeat(8);
  await supplier.fill(draft);
  await click("Mensagens EAI");
  await click("Compras");
  assert.equal(
    await supplier.inputValue(),
    draft,
    "Rascunho preservado na troca de aba",
  );
  await click("Atualizar");
  await p.locator(".fx form").waitFor();
  assert.equal(
    await supplier.inputValue(),
    draft,
    "Rascunho preservado na atualização",
  );
  await focusPress("Solicitar aprovação");
  await btn("Aprovar pela gestão").waitFor();
  await scan("compras");
  await click("Aprovar pela gestão");
  await click("Aprovar pelo financeiro");
  await click("Ver mensagens EAI");
  await click("Simular indisponibilidade");
  await p.locator(".fx article").getByText("Destino indisponível").waitFor();
  const queue = p.getByLabel("Exibir na fila");
  await queue.selectOption("recovery");
  await p.locator(".fx article").getByText("Destino indisponível").waitFor();
  await scan("falha");
  await p.setViewportSize({ width: 390, height: 844 });
  await click("Perder confirmação");
  await p.locator(".fx article").getByText("Sem confirmação").waitFor();
  const receipt = await p.locator(".fx article small").innerText();
  assert.match(receipt, /SIM-ERP-000001/);
  await p.setViewportSize(desktop);
  await go("ops");
  await click("Control Center");
  await waitText("Saúde da operação");
  await p.locator(".ctrl").getByText("SC-0001").waitFor();
  await theme(1);
  await scan("controle");
  await click("Segurança");
  await waitText("Controles de acesso");
  await scan("seguranca");
  await go("exchange");
  await click("Mensagens EAI");
  await queue.selectOption("recovery");
  await click("Recuperar envio");
  await waitText("Nenhum envio para recuperar.");
  await queue.selectOption("all");
  await p.locator(".fx article").getByText("Confirmada").waitFor();
  assert.equal(await p.locator(".fx article small").innerText(), receipt);
  assert.match(await p.locator(".fx article").innerText(), /Tentativas 3/);
  await click("Histórico");
  await waitText("Decisões e tentativas");
  await scan("historico");
  await click("Compras");
  await supplier.fill("Fornecedor de teste");
  await click("Solicitar aprovação");
  await click("Recusar");
  await p.getByLabel("Motivo da recusa").fill("abc");
  assert.ok(!(await btn("Confirmar recusa").isEnabled()));
  await p.getByLabel("Motivo da recusa").fill("Conferir limite de compra");
  await scan("recusa");
  await click("Confirmar recusa");
  await p.locator(".fx article").getByText("Recusada").waitFor();
  for (let n = 3; n <= 16; n++) {
    await click("Solicitar aprovação");
    await p
      .locator(".fx article")
      .filter({ hasText: "SC-" + String(n).padStart(4, "0") })
      .waitFor();
  }
  await click("Próxima");
  await waitText("Página 2");
  await p.locator(".fx article").filter({ hasText: "SC-0001" }).waitFor();
  assert.equal(await p.locator(".fx article").count(), 1);
  await click("Mensagens EAI");
  await p.locator(".fx article").getByText("Confirmada").waitFor();
  assert.equal(await btn("Próxima").count(), 0, "A paginação é por aba");
  await go("cases");
  await waitText("Simulações de operação");
  await theme(2);
  const options = p.locator(".simChoices button");
  assert.equal(await options.count(), 10);
  for (let i = 0; i < 10; i++) {
    await options.nth(i).click();
    await click(i === 9 ? "Autorizar reserva de teste" : "Executar simulação");
    await p.locator(".simProof").waitFor();
    await waitText(i + 1 + " de 10 conferidas");
  }
  await scan("simulacoes");
  await click("Assistente");
  await click("Relatório de riscos");
  await p.locator(".fact").waitFor();
  console.log("Riscos", (await p.locator(".fact").innerText()).slice(0, 120));
  assert.equal(await btn("Confirmar e executar").count(), 0);
  await scan("riscos");
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "hidden" });
  await click("Assistente");
  await click("Abrir tarefas do relatório de riscos");
  await p.locator(".fact").waitFor();
  await scan("proposta");
  assert.equal(await btn("Confirmar e executar").count(), 1);
  await click("Confirmar e executar");
  await p.locator(".worker article").first().waitFor();
  await p
    .locator(".worker")
    .getByText("Concluída", { exact: true })
    .first()
    .waitFor();

  await click("Fechar");

  const reduced = [
    [320, 568],
    [390, 844, 2],
    [820, 1180],
    [1366, 768],
    [1920, 1080],
  ];
  for (let i = 0; i < 3; i++) {
    await theme(i);
    if (i !== 2) {
      await go("cases");
      await waitText("Simulações de operação");
      if (await btn("Repetir simulação").count()) await p.reload();
      await btn("Executar simulação").waitFor();
      await focusPress("Executar simulação");
      await p.locator(".simProof").waitFor();
      await scan("repeticao", reduced);
    }
    if (i !== 1) {
      await go("ops");
      await click("Control Center");
      await waitText("Saúde da operação");
      await scan("controle", reduced);
      await click("Segurança");
      await waitText("Controles de acesso");
      await scan("seguranca", reduced);
    }
    if (i !== 0) {
      await go("exchange");
      await p.locator(".fx form").waitFor();
      await scan("lista", reduced);
      await click("Mensagens EAI");
      await waitText("Fila de integração");
      await scan("envio", reduced);
    }
    if (i !== 2) {
      await click("Assistente");
      await click("Relatório de riscos");
      await p.locator(".fact").waitFor();
      await scan("riscos", reduced);
      await click("Fechar");
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
  assert.deepEqual(violations, []);
} catch (e) {
  console.error((await p.locator("body").innerText()).slice(-900));
  throw e;
} finally {
  writeFileSync(
    resolve(target, "report.json"),
    JSON.stringify({ checks, samples, failures, violations, errors }, null, 2),
  );
  console.log(
    JSON.stringify({
      checks: checks.length,
      samples: samples.length,
      failures: failures.length,
      violations: violations.length,
      errors,
    }),
  );
  await b.close();
  server.close();
}
