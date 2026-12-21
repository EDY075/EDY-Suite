import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const server = process.argv[2]
  ? null
  : await preview({
      mode: "showcase",
      preview: { host: "127.0.0.1", port: 4782 },
    });
const url = process.argv[2] || server.resolvedUrls.local[0];
const b = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
const ctx = await b.newContext({
  locale: "pt-BR",
  viewport: { width: 1366, height: 900 },
  reducedMotion: "reduce",
});
const p = await ctx.newPage(),
  problems = [];
ctx.on("request", (r) => {
  if (
    !r.url().startsWith("blob:") &&
    (new URL(r.url()).origin !== new URL(url).origin ||
      r.method() !== "GET" ||
      r.url().includes("/api/"))
  )
    problems.push(r.method() + " " + r.url().split("?")[0]);
});
p.on("pageerror", (e) => {
  problems.push(e.message);
  console.error(e.message);
});
p.on("console", (m) => {
  if (m.type() === "error") console.error(m.text().slice(0, 420));
});
p.on("dialog", (d) => d.accept());
p.setDefaultTimeout(7500);
const click = (name) =>
  p.getByRole("button", { name, exact: true }).first().click();
try {
  await p.goto(url);
  await p.getByRole("heading", { name: "Ecossistema EDY" }).waitFor();
  assert.equal(await p.locator(".ecoGrid button").count(), 16);
  await p.getByLabel("Escolha uma situação").selectOption("retry");
  await click("Iniciar venda");
  for (let n = 1; n <= 13; n++) {
    await p
      .locator(".ecoTimeline li")
      .nth(n - 1)
      .waitFor();
    if (n === 4) {
      await p.reload();
      await p.locator(".ecoTimeline li").nth(3).waitFor();
    }
    if (n === 8)
      await p.getByRole("button", { name: "Corrigir e reenviar" }).waitFor();
    await p.locator(".ecoDecision .primary").click();
  }
  await p.getByRole("heading", { name: "Venda concluída" }).waitFor();
  const download = p.waitForEvent("download");
  await click("Exportar JSON");
  const { run } = JSON.parse(
    readFileSync(await (await download).path(), "utf8"),
  );
  assert.equal(run.receivedCents, 150000);
  assert.equal(run.events.length, 14);
  console.log("Recusa, correção e recebimento", run.receivedCents);
  const second = await ctx.newPage();
  await second.goto(url + "#scenario?run=1");
  await second.getByRole("alert").waitFor({ timeout: 8500 });
  await second.close();
  for (const a of [
    "hub",
    "sales",
    "batches",
    "lab",
    "wms",
    "fiscal",
    "tms",
    "bi",
    "ops",
    "cases",
    "industry",
    "exchange",
    "scenario",
  ]) {
    await p.goto(url + "#" + a);
    await p.locator("h1").waitFor();
    await p.waitForTimeout(380);
    assert.equal(await p.getByRole("alert").count(), 0, a);
  }
  await click("Assistente");
  await click("Executar venda completa em segundo plano");
  await click("Confirmar e executar");
  await p.locator(".worker article").first().waitFor();
  await click("Fechar");
  await p.goto(url + "#bi");
  await p.reload();
  await p.locator(".askBtn i").waitFor();
  await p.locator(".askBtn i").waitFor({ state: "hidden", timeout: 21000 });
  await click("Assistente");
  await click("Execuções");
  await p.locator(".worker").getByText("Concluída", { exact: true }).waitFor();
  await click("Fechar");
  await click("Reiniciar simulação");
  await p.waitForURL("**/#scenario");
  await p.getByRole("button", { name: "Iniciar venda" }).waitFor();
  assert.deepEqual(problems, []);
  console.log(
    "13 painéis, abas isoladas, retomada de tarefa, reinício e rede conferidos",
  );
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(-680), problems);
  throw e;
} finally {
  await b.close();
  server?.httpServer.close();
}
