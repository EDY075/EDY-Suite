import assert from "node:assert/strict";
import { chromium } from "playwright";
import { buildApp } from "../server/app.ts";

const app = await buildApp({ demo: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const url = await app.listen({ host: "127.0.0.1", port: 0 });
  const p = await browser.newPage({ locale: "pt-BR", reducedMotion: "reduce" });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const requests = [];
  await p.route("**/api/hub/services", (route) => {
    requests.push(route);
  });
  const next = async () => {
    const end = Date.now() + 5000;
    while (!requests.length && Date.now() < end)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(requests.length, "A consulta não foi iniciada");
    return requests.shift();
  };
  await p.goto(url + "/#hub");
  const panel = p
    .locator("section.panel")
    .filter({ has: p.getByRole("heading", { name: "Integrações" }) });
  const loading = panel.getByText("Consultando serviços locais…");
  const update = p.getByRole("button", { name: "Atualizar dados" });
  await loading.waitFor();
  const fail = { status: 500, json: { message: "erro de teste" } };
  await (await next()).fulfill(fail);
  await panel.getByRole("alert").waitFor();
  const retry = panel.getByRole("button", { name: "Tentar novamente" });
  await retry.waitFor();
  await matrix(p, retry, "integracoes", [370, 560, 760, 960, 1100, 1210]);
  await retry.focus();
  await p.keyboard.press("Enter");
  await loading.waitFor();
  await (await next()).fulfill({ json: [] });
  await panel
    .getByText("Nenhum serviço local disponível neste ambiente.")
    .waitFor();
  await update.click();
  const old = await next();
  await update.click();
  const latest = await next();
  await latest.fulfill({
    json: [
      { name: "Serviço de teste", ok: true, info: "Teste local", port: 3390 },
    ],
  });
  const success = panel.getByRole("link", {
    name: "Abrir Serviço de teste em outra aba",
  });
  await success.waitFor();
  await old.fulfill(fail);
  await p.waitForLoadState("networkidle");
  assert.ok(await success.isVisible());
  assert.equal(await panel.getByRole("alert").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Integrações: espera, falha, nova tentativa, vazio e resposta fora de ordem.",
  );
} finally {
  await browser.close();
  await app.close();
}

async function matrix(p, target, flow, breakpoints) {
  const sizes = [
    [320, 568],
    [360, 800],
    [390, 844],
    [430, 932],
    [768, 1024],
    [820, 1180],
    [844, 390],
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
    ...breakpoints.flatMap((w) => [
      [w - 1, 800],
      [w + 1, 800],
    ]),
  ];
  const errors = [];
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height });
    for (const scale of [320, 390, 768, 1280].includes(width) ? [1, 2] : [1]) {
      await p.evaluate((s) => {
        document.documentElement.style.fontSize = s === 1 ? "" : "200%";
      }, scale);
      await target.scrollIntoViewIfNeeded();
      const issues = await target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [
          document.documentElement.scrollWidth > innerWidth + 1 && "documento",
          (r.left < -1 ||
            r.right > innerWidth + 1 ||
            el.scrollWidth > el.clientWidth + 1) &&
            "largura",
          (r.top < -1 ||
            r.bottom > innerHeight + 1 ||
            el.scrollHeight > el.clientHeight + 1) &&
            "altura",
          !el.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          ) && "sobreposição",
        ].filter(Boolean);
      });
      if (issues.length) errors.push({ width, height, scale, issues });
      if ([390, 1440].includes(width) && scale === 1)
        await p.screenshot({ path: ".cache/" + flow + "-" + width + ".png" });
    }
  }
  await p.setViewportSize({ width: 1280, height: 800 });
  assert.deepEqual(errors, []);
  console.log(sizes.length + " dimensões e 4 testes com texto ampliado.");
}
