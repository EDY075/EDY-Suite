import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { extname, resolve } from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { sample } from "../totvs/src/contract.ts";

const dist = fileURLToPath(new URL("../totvs/dist/browser/", import.meta.url));
const out = fileURLToPath(new URL("../.cache/totvs/", import.meta.url));
mkdirSync(out, { recursive: true });
const server = createServer((req, res) => {
  const path = req.url.slice(1);
  if (!/^(?:index\.html|(?:media\/)?[\w.-]+\.(?:js|css|woff2))$/.test(path)) {
    res.writeHead(404).end();
    return;
  }
  try {
    res.writeHead(200, {
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      "Content-Type": {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".woff2": "font/woff2",
      }[extname(path)],
    });
    res.end(readFileSync(resolve(dist, path)));
  } catch {
    res.end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
const url = "http://127.0.0.1:" + server.address().port;
const errors = [];
const results = [];
try {
  const context = await browser.newContext({
    reducedMotion: "reduce",
    locale: "pt-BR",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.warn(e.message);
  });
  page.on("request", (r) => {
    if (!r.url().startsWith(url + "/") && !r.url().startsWith("blob:"))
      errors.push(r.url());
  });
  await page.goto(url + "/index.html");
  const role = (name) => page.getByRole("button", { name, exact: true });
  await role("Importar JSON").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const file = page.locator('input[type="file"]');
  const open = async (data) =>
    file.setInputFiles({
      name: "recibo.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  await open(sample);
  await page.getByText(/Arquivo local/).waitFor();
  const download = page.waitForEvent("download");
  await role("Baixar cópia").click();
  assert.deepEqual(
    JSON.parse(readFileSync(await (await download).path(), "utf8")),
    sample,
  );
  await open({ schema: "v2" });
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator("#origem").inputValue(), "PV-00001");
  await file.setInputFiles({
    name: "grande.json",
    mimeType: "application/json",
    buffer: Buffer.alloc(65537),
  });
  await page.getByText(/64 KB/).waitFor();
  await open({ ...sample, SC6: [{ ...sample.SC6[0], C6_QTDVEN: 5 }] });
  await page.getByText(/187500/).waitFor();
  assert(await role("Baixar cópia").isDisabled());
  await page.getByRole("searchbox").fill("inexistente");
  await page.getByText(/Nenhum campo/).waitFor();
  await role("Limpar busca").click();
  await page.locator('[id="SC6.C6_QTDVEN"]').fill("4");
  assert(await role("Baixar cópia").isEnabled());
  await role("Restaurar").click();
  await role("Abrir exemplo").click();
  await page.getByText(/Exemplo do laboratório/).waitFor();
  const sizes = [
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
    [539, 860],
    [540, 860],
    [541, 860],
    [809, 900],
    [810, 900],
    [811, 900],
  ];
  for (const theme of ["grafite", "nevoa", "ardosia"]) {
    await page.getByRole("combobox").selectOption(theme);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      for (const scale of [100, 200]) {
        const overflow = await page.evaluate((scale) => {
          document.documentElement.style.fontSize = scale + "%";
          return [
            document.documentElement.scrollWidth > window.innerWidth,
            ...Array.from(
              document.querySelectorAll("button,.field,.po-info-value"),
            )
              .filter((n) => n.scrollWidth > n.clientWidth + 1)
              .map((n) => n.textContent.slice(0, 30)),
          ];
        }, scale);
        results.push({ theme, width, height, scale });
        if (overflow[0] || overflow.length > 1)
          errors.push([results.at(-1), overflow]);
        if ([390, 1440].includes(width) && scale === 100) {
          await page.screenshot({
            path: resolve(out, theme + "-" + width + ".png"),
            fullPage: true,
          });
          const axe = await new AxeBuilder({ page }).analyze();
          errors.push(
            ...axe.violations.map((v) => [
              theme,
              width,
              v.id,
              v.nodes.slice(0, 2).map((n) => n.target),
            ]),
          );
        }
      }
    }
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("searchbox").focus();
  await page.keyboard.type("cliente");
  assert.equal(await page.locator(".field").count(), 1);
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement.id),
    "SC5.C5_CLIENTE",
  );
  await page.keyboard.press("Control+a");
  await page.keyboard.type("bad");
  assert(await role("Baixar cópia").isDisabled());
  writeFileSync(
    resolve(out, "results.json"),
    JSON.stringify({ results, errors }, null, 2),
  );
  console.log(
    results.length,
    errors.length,
    JSON.stringify(errors.slice(0, 6)),
  );
  assert.equal(errors.length, 0);
} finally {
  await browser.close();
  server.close();
}
