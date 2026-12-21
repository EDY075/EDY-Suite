import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { buildApp } from "../server/app.ts";
const suite = await buildApp({ demo: true });
const url = await suite.listen({ port: 0, host: "127.0.0.1" });
const b = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
const ctx = await b.newContext({
  locale: "pt-BR",
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
const p = await ctx.newPage(),
  path = ".cache/ui/",
  errors = [];
mkdirSync(path, { recursive: true });
p.on("pageerror", (e) => errors.push(e.message));
p.on("dialog", (d) => d.accept());
p.setDefaultTimeout(4200);
const click = (name, r = p) =>
  r.getByRole("button", { name, exact: true }).first().click();
const theme = async (name, key) => {
  await click("Alternar tema");
  const group = p.getByRole("group", { name: "Aparência" });
  await group.getByRole("button", { name }).click();
  assert.equal(await p.locator("html").getAttribute("data-theme"), key);
  assert.equal(await p.evaluate(() => localStorage.theme), key);
  assert.equal(await group.count(), 0);
};
const snap = async (name) => {
  await p.waitForTimeout(300);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path + name + ".png" });
  console.log(name);
};
const go = async (a) => {
  await p.goto(url + "/#" + a);
  await p.locator("h1").waitFor();
  await p.waitForTimeout(200);
};
try {
  for (const a of [
    "hub",
    "sales",
    "lab",
    "wms",
    "tms",
    "fiscal",
    "bi",
    "batches",
    "ops",
    "cases",
    "industry",
    "exchange",
  ]) {
    await go(a);
    await snap(a);
  }
  await go("hub");
  await p.getByLabel("Pedido acompanhado").selectOption("1");
  await snap("hub-start");
  await p.locator(".trace button").first().click();
  await p.locator(".lab-row").filter({ hasText: "PV-00001" }).waitFor();
  assert.equal(await p.locator(".lab-row:not(.lab-head)").count(), 1);
  await go("hub");
  await p.getByLabel("Pedido acompanhado").selectOption("1");
  await p.locator(".track button").nth(1).click();
  await p.locator(".lg-row").filter({ hasText: "PV-00001" }).waitFor();
  assert.equal(await p.locator(".lg-row").count(), 1);
  await go("sales");
  await p.getByLabel("Pesquisar pedidos").fill("PV-00001");
  await click("Buscar");
  await snap("sales-ok");
  await go("lab");
  const row = (c) => p.locator(c).filter({ hasText: "PV-00001" }).first();
  await click("Preparar", row(".lab-row"));
  await click("Simular pedido");
  await p
    .locator("dialog[open]")
    .getByText("SIM-LAB-000001", { exact: true })
    .first()
    .waitFor();
  await snap("lab-ok");
  await click("Fechar");
  await go("fiscal");
  for (const name of [
    "Importar XML",
    "Usar exemplo",
    "Analisar XML",
    "Registrar nota",
    "Marcar como conferida",
  ])
    await click(name);
  await snap("fiscal-ok");
  await click("Fechar");
  await go("wms");
  for (const name of ["Reservar", "Separar"]) {
    await click(name, row(".lg-row"));
    await click("Confirmar");
    await p.locator("dialog[open]").waitFor({ state: "hidden" });
    if (name === "Reservar") await snap("wms-ok");
  }
  await go("tms");
  await click("Despachar", row(".lg-row"));
  for (const [k, v] of Object.entries({
    carrier: "Via Sul",
    tracking: "RTE-1208",
    days: "2",
  }))
    await p.locator("input[name=" + k + "]").fill(v);
  await click("Confirmar");
  await row(".lg-row")
    .getByText(/RTE-1208/)
    .first()
    .waitFor();
  await snap("tms-ok");
  await go("bi");
  await snap("bi-ok");
  await go("hub");
  await p.getByLabel("Pedido acompanhado").selectOption("1");
  await click("Assistente");
  await click("Onde está o PV-00001?");
  await p.locator(".fact").filter({ hasText: "Em trânsito" }).waitFor();
  await snap("assist");
  await click("Preparar tarefa");
  await click("Confirmar tarefa");
  await p
    .locator(".taskTitle")
    .filter({ hasText: "Verificar PV-00001" })
    .first()
    .waitFor();
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 7000 });
  await snap("hub-ok");
  if (!process.argv.includes("--quick")) await matrix();
  assert.deepEqual(errors, []);
} catch (e) {
  await snap("failure");
  console.error((await p.locator("body").innerText()).slice(-460), errors);
  throw e;
} finally {
  await b.close();
  await suite.close();
}

async function matrix() {
  const checks = [],
    axe = [],
    failures = [];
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
    ...[370, 560, 760, 960, 1210].flatMap((w) => [
      [w - 1, 820],
      [w + 1, 820],
    ]),
  ];
  async function scan(name) {
    console.log("Tela", name);
    await p.evaluate(() => document.fonts.ready);
    const results = await new AxeBuilder({ page: p })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const v of results.violations)
      axe.push({
        name,
        rule: v.id,
        details: v.nodes.map((n) => [n.target, n.failureSummary]),
      });

    for (const [width, height, z = 1] of matrix) {
      await p.setViewportSize({ width, height });
      const issues = await p.evaluate(async (z) => {
        document.documentElement.style.fontSize = 100 * z + "%";
        await new Promise((r) => requestAnimationFrame(r));
        const over = [
          ...document.querySelectorAll(
            "button,.themeOptions,.lg-row,.lab-row,h1,h2,.metrics strong,dialog,header,.panel,.actions,form,.inner",
          ),
        ]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 3)
          .map((e) => [e.className, e.scrollWidth - e.clientWidth]);
        if (document.documentElement.scrollWidth > innerWidth + 1)
          over.push(["app", document.documentElement.scrollWidth - innerWidth]);
        return over;
      }, z);
      checks.push([name, width, height, z]);
      if (issues.length) failures.push([name, width, z, issues.slice(0, 4)]);
      if (width === 390 && z === 1) await snap(name + "-mobile");
    }
    await p.evaluate(() => (document.documentElement.style.fontSize = "100%"));
    await p.setViewportSize({ width: 1440, height: 900 });
  }

  for (const a of [
    "hub",
    "sales",
    "lab",
    "wms",
    "tms",
    "fiscal",
    "bi",
    "batches",
    "ops",
    "cases",
    "industry",
    "exchange",
  ]) {
    await go(a);
    await scan(a);
  }
  await go("batches");
  await click("Abrir grupo");
  await click("Registrar devolução");
  await scan("returns");
  await p.locator("dialog textarea").fill("Recebido sem avarias");
  await p.getByLabel("Conferi os produtos recebidos").check();
  await click("Confirmar devolução");
  await p.locator("dialog[open]").waitFor({ state: "hidden" });
  await snap("return-ok");
  await click("Voltar aos grupos");
  await click("Novo grupo");
  await scan("group-edit");
  const modal = p.locator("dialog[open]");
  await modal.getByLabel("Cliente", { exact: true }).fill("Rede de Teste");
  await modal.getByLabel("Cidade", { exact: true }).fill("Juiz de Fora");
  for (const index of [1, 2]) {
    await modal.getByLabel("Produto " + index).selectOption(String(index));
    await modal.getByLabel("Unidades " + index).fill(String(index + 1));
  }
  await click("Criar grupo");
  await p.locator("dialog[open]").waitFor({ state: "hidden" });
  await p.getByText("Rede de Teste", { exact: false }).first().waitFor();
  await snap("group-ok");
  await go("ops");
  await p.getByLabel("Filtrar atividade por área").selectOption("batches");
  await p.getByText("Devolução", { exact: true }).waitFor();
  await snap("ops-ok");
  const exported = p.waitForEvent("download");
  await click("Exportar página");
  assert.ok((await exported).suggestedFilename().endsWith(".json"));
  await click("Fila de envio");
  await p.getByText("Nenhum envio registrado.").waitFor();
  await click("Eventos de acesso");
  await go("hub");
  assert.equal(await p.locator(".askBtn").innerText(), "");
  assert.equal(await p.locator(".askBtn svg").count(), 1);
  await click("Alternar tema");
  await p.keyboard.press("Escape");
  assert.equal(await p.getByRole("group", { name: "Aparência" }).count(), 0);
  await theme("Névoa", "nevoa");
  await p.reload();
  await p.locator("h1").waitFor();
  assert.equal(await p.locator("html").getAttribute("data-theme"), "nevoa");
  await snap("light");
  await scan("light");
  await click("Recolher menu");
  await snap("compact");
  await click("Expandir menu");
  await click("Assistente");
  await scan("dialog");
  await click("Fechar");
  await go("sales");
  await click("Importar empresas");
  await click("Usar exemplo");
  await click("Importar CSV");
  await click("Novo pedido");
  await scan("new");
  await p
    .locator("dialog select")
    .first()
    .selectOption({ label: "Ilha Central · Santos" });
  await p.locator("dialog select").last().selectOption("1");
  await click("Criar pedido");
  await p.getByText("PV-00013", { exact: true }).waitFor();
  await go("bi");
  for (const name of ["Importar vendas", "Importar chamados"]) {
    await click(name);
    await click("Usar exemplo");
    await click("Importar resumo");
    await p.locator("dialog[open]").waitFor({ state: "hidden" });
  }
  const download = p.waitForEvent("download");
  await click("Exportar CSV");
  assert.ok((await download).suggestedFilename().endsWith(".csv"));
  await go("scenario");
  await p.getByRole("heading", { name: "Ecossistema EDY" }).waitFor();
  await p.locator(".toast").waitFor({ state: "hidden", timeout: 7000 });
  await snap("map-light");
  await theme("Ardósia", "ardosia");
  await click("Alternar tema");
  await scan("slate");
  await p.keyboard.press("Escape");
  await snap("map-slate");
  await theme("Grafite", "grafite");
  await scan("map");
  await snap("map");
  assert.equal(await p.locator(".ecoGrid button").count(), 16);
  for (const item of await p.locator(".ecoGrid button").all()) {
    await item.click();
    assert.equal(await item.getAttribute("aria-pressed"), "true");
  }
  await p.getByLabel("Escolha uma situação").selectOption("retry");
  await click("Iniciar venda");
  const nextAction = p.locator(".ecoDecision .primary");
  const advance = async () => {
    const response = p.waitForResponse((r) =>
      r.url().endsWith("/api/scenario/advance"),
    );
    await nextAction.click();
    const r = await response;
    assert.ok(r.ok(), await r.text());
    const run = await r.json();
    await p
      .locator(".ecoTimeline li")
      .first()
      .getByRole("heading", { name: run.events.at(-1).title, exact: true })
      .waitFor();
    return run;
  };
  await click("Executar automático");
  await theme("Névoa", "nevoa");
  await theme("Grafite", "grafite");
  await p
    .locator(".ecoTimeline li")
    .first()
    .getByText("Pedido confirmado")
    .waitFor({ timeout: 7500 });
  await click("Pausar");
  await p.reload();
  await p
    .locator(".ecoTimeline li")
    .first()
    .getByText("Pedido confirmado")
    .waitFor();
  let run;
  for (let n = 0; n < 10; n++) {
    run = await advance();
    if (run.events.at(-1).failed) break;
  }
  assert.equal(run.next, "fiscal");
  await p.getByRole("button", { name: "Corrigir e reenviar" }).waitFor();
  await snap("refusal");
  await scan("refusal");
  await p.locator(".ecoTimeline li").first().getByRole("button").click();
  await p.locator("dialog[open] pre").waitFor();
  await scan("receipt");
  await click("Fechar");
  await advance();
  await p.setViewportSize({ width: 390, height: 844 });
  await click("Executar automático");
  await click("Abrir menu");
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Executar automático" }).waitFor();
  for (let n = 0; n < 9; n++) {
    run = await advance();
    if (!run.next) break;
  }
  assert.equal(run.receivedCents, 150000);
  await p.setViewportSize({ width: 1440, height: 900 });
  await click("Perguntar ao assistente");
  await p.locator(".fact").filter({ hasText: "Pagamento recebido" }).waitFor();
  await click("Fechar");
  const exporting = p.waitForEvent("download");
  await click("Exportar JSON");
  const receipt = JSON.parse(
    readFileSync(await (await exporting).path(), "utf8"),
  );
  assert.equal(receipt.simulation, true);
  assert.equal(receipt.run.events.length, 14);
  await scan("paid");
  await snap("paid");
  await click("Conferir indicadores");
  await p.getByRole("region", { name: "Percursos do ecossistema" }).waitFor();
  await scan("summary");
  const file = p.waitForEvent("download");
  await click("Exportar CSV");
  assert.match(
    readFileSync(await (await file).path(), "utf8"),
    /Recebido.*150000/,
  );
  await go("ops");
  await click("Percursos");
  await scan("runs");
  await click("Ver resultado");
  await click("Ver pedido na Central");
  await click("Ver percurso");
  await p.getByRole("heading", { name: "Venda concluída" }).waitFor();
  await go("scenario?run=989898");
  await p.getByRole("alert").waitFor();
  await click("Visão geral");
  await p.getByRole("heading", { name: "Ecossistema EDY" }).waitFor();

  await go("hub");
  const consult = async (text) => {
    await p.getByLabel("Consulta", { exact: true }).fill(text);
    await click("Consultar");
  };
  await click("Assistente");
  await consult("Abrir Warehouse");
  await p.waitForURL("**/#wms");
  await click("Assistente");
  await consult("Importar XML");
  await p.waitForURL("**/#fiscal?import=xml");
  await p.locator("dialog[open]").waitFor();
  await click("Fechar");
  await click("Assistente");
  await click("Exportar relatório de 7 dias");
  const report = p.waitForEvent("download");
  await click("Baixar CSV · 7 dias");
  assert.match((await report).suggestedFilename(), /7d.csv$/);
  await consult("Executar venda completa em segundo plano");
  await p.locator(".workerConfirm").waitFor();
  await snap("confirm");
  await scan("confirm");
  await click("Confirmar e executar");
  await p.locator(".worker article").first().waitFor();
  await click("Fechar");
  await click("Intelligence", p.locator("nav"));
  await p.waitForURL("**/#bi");
  await p.locator(".askBtn i").waitFor();
  await p.locator(".askBtn i").waitFor({ state: "hidden", timeout: 19500 });
  await click("Assistente");
  await click("Execuções");
  await p.locator(".worker").getByText("Concluída", { exact: true }).waitFor();
  await scan("jobs");
  await snap("jobs");
  await p
    .locator(".worker article")
    .first()
    .getByRole("button")
    .first()
    .click();
  await p.getByRole("heading", { name: "Venda concluída" }).waitFor();

  writeFileSync(
    path + "report.json",
    JSON.stringify({ checks: checks.length, failures, axe }, null, 2),
  );
  console.log(
    checks.length,
    "verificações",
    failures.length,
    "falhas de layout",
    axe.length,
    "violações",
  );
  assert.equal(axe.length + failures.length, 0);
}
