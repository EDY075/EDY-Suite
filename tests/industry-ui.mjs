import { createServer } from "vite";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { strict as assert } from "node:assert";
import { mkdirSync, writeFileSync } from "node:fs";
const folder = ".cache/industry";
mkdirSync(folder, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, open: false, hmr: false, watch: null },
  cacheDir: "node_modules/.vite-industry",
});
await server.listen();
const root = server.resolvedUrls.local[0] + "tests/industry.html";
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
const errors = [],
  report = [];
try {
  const ctx = await browser.newContext({
    reducedMotion: "reduce",
    locale: "pt-BR",
    viewport: { width: 1366, height: 768 },
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  p.setDefaultTimeout(12000);
  p.setDefaultNavigationTimeout(60000);
  const dialog = p.locator("dialog[open]");
  const click = (name, where = p) =>
    where.getByRole("button", { name, exact: true }).click();
  const check = async (state) => {
    const result = await p.evaluate(() => {
      const over = Array.from(
        document.querySelectorAll(
          ".industry :is(button,input,select,dialog,label,section,h1,h2,h3,.ind-row,.ind-line,.ind-part,.metrics)",
        ),
      )
        .filter((el) => el.scrollWidth > el.clientWidth + 2 && el.clientWidth)
        .map((el) => el.outerHTML.slice(0, 100));
      return {
        width: window.innerWidth,
        excess: document.documentElement.scrollWidth - window.innerWidth,
        over,
      };
    });
    report.push({ state, ...result });
    if (result.excess || result.over.length) errors.push({ state, ...result });
  };
  const inspect = async (state) => {
    const results = await new AxeBuilder({ page: p })
      .include(".industry")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const v of results.violations)
      errors.push({ state, rule: v.id, nodes: v.nodes.map((n) => n.target) });
  };
  const viewports = [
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
    [364, 760],
    [366, 760],
    [646, 760],
    [648, 760],
    [850, 760],
    [852, 760],
    [844, 390],
  ];
  async function sweep(name) {
    for (const [width, height] of viewports) {
      await p.setViewportSize({ width, height });
      await check(name);
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await p.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await check(name + " 200%");
    await p.evaluate(() => (document.documentElement.style.fontSize = ""));
    await p.setViewportSize({ width: 1366, height: 768 });
  }
  await p.goto(root);
  await p.getByText("Criar ordem", { exact: true }).waitFor();
  await p.evaluate(() => document.fonts.ready);
  for (const breakpoint of [336, 608, 800])
    for (const delta of [-1, 1]) {
      let width = breakpoint + delta + 38;
      for (let i = 0; i < 5; i++) {
        await p.setViewportSize({ width, height: 840 });
        const actual = await p
          .locator(".industry")
          .evaluate((el) => el.clientWidth);
        if (actual === breakpoint + delta) break;
        width += breakpoint + delta - actual;
      }
      viewports.push([width, 840]);
    }
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.screenshot({ path: folder + "/planejar.png", fullPage: true });
  await sweep("Planejamento");
  await inspect("Planejamento");
  await p.getByLabel("Quantidade", { exact: true }).fill("25");
  await click("Repor CELL");
  await sweep("Recebimento");
  await dialog.getByLabel("Lote do fornecedor").fill("ini-cell");
  await click("Receber material", dialog);
  await dialog.getByRole("alert").waitFor();
  await check("Duplicação");
  await dialog.getByLabel("Lote do fornecedor").fill("BAT-42");
  await click("Receber material", dialog);
  await dialog.waitFor({ state: "hidden" });
  await click("Criar ordem");
  await click("Reservar materiais");
  await click("Iniciar montagem");
  await click("Registrar parada");
  await dialog
    .getByLabel("Motivo da parada")
    .fill("Falha no alinhamento da lente.");
  await click("Registrar parada", dialog);
  await dialog.waitFor({ state: "hidden" });
  await p.getByText("Produção interrompida.", { exact: false }).waitFor();
  await sweep("Parada");
  await click("Retomar montagem");
  await dialog.getByLabel("Serviço realizado").fill("Realinhamento da lente.");
  await click("Retomar montagem", dialog);
  await click("Enviar para inspeção");
  await click("Registrar inspeção");
  await inspect("Inspeção");
  await dialog.getByLabel("Unidades aprovadas").fill("23");
  await click("Registrar inspeção", dialog);
  await click("Liberar para o estoque");
  await click("Liberar para o estoque", dialog);
  await p.getByText("Saldo livre de 115 un.", { exact: false }).waitFor();
  await sweep("Lote liberado");
  for (const theme of ["grafite", "nevoa", "ardosia"]) {
    await p.evaluate(
      (t) => (document.documentElement.dataset.theme = t),
      theme,
    );
    await inspect(theme);
    await p.screenshot({
      path: folder + "/lote-" + theme + ".png",
      fullPage: true,
    });
  }
  await p.getByLabel("Pesquisar ordem, SKU ou lote").fill("BAT-42");
  await click("Buscar");
  await p.goto(root + "?list");
  await click("Próxima");
  await p.getByText("2 de 2").waitFor();
  await sweep("Fila");
  await click("Anterior");
  await p.goto(root + "?list&viewer");
  await p.getByText("Necessidade de materiais").waitFor();
  assert.equal(
    await p
      .getByRole("button", {
        name: /Reservar materiais|Nova ordem|Receber material/,
      })
      .count(),
    0,
  );
  await p.keyboard.press("Tab");
  await check("Consulta");
  assert.ok(await p.locator(":focus-visible").count());
  console.log(report.length, "verificações", errors.length, "ocorrências");
  assert.deepEqual(errors, []);
} finally {
  writeFileSync(
    folder + "/matrix.json",
    JSON.stringify({ report, errors }, null, 2),
  );
  await browser.close();
  await server.close();
}
