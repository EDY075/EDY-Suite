import { chromium } from "playwright";
import { buildApp } from "../server/app.ts";
import { areaName, areas, allowed } from "../shared.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const users = ["viewer", "lab", "sales", "wms", "tms", "fiscal", "admin"].map(
  (role) => ({ role, id: role, name: "Teste " + role, token: randomUUID() }),
);
const app = await buildApp({ fixtures: true, users });
const url = await app.listen({ host: "127.0.0.1", port: 0 });
const b = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
try {
  const errors = [];
  for (const u of users) {
    const p = await b.newPage({
      viewport: { width: 1366, height: 768 },
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(8500);
    p.on("pageerror", (e) => errors.push(e.message));
    const btn = (name) => p.getByRole("button", { name, exact: true });
    await p.goto(url);
    await p.getByLabel("Chave de acesso").fill(u.token);
    await btn("Entrar").click();
    await p.getByLabel("Pedido acompanhado").selectOption("1");
    for (const a of areas)
      assert.equal(
        await p
          .locator("nav")
          .getByRole("button", { name: areaName[a], exact: true })
          .count(),
        Number(allowed(u.role, a)),
      );
    if (u.role === "viewer") {
      await btn("Pedidos").click();
      await p.locator("table").waitFor();
      assert.equal(await btn("Novo pedido").count(), 0);
      await p.keyboard.press("Control+k");
      await btn("Onde está o PV-00001?").click();
      await p.locator(".fact").waitFor();
      assert.equal(await btn("Preparar tarefa").count(), 0);
      await p.keyboard.press("Escape");
    }
    if (u.role === "admin") {
      for (const [name, source] of [
        ["CRM", "crm"],
        ["Enterprise", "enterprise"],
        ["Help Desk", "helpdesk"],
      ]) {
        await p.locator("button.taskLine").filter({ hasText: name }).click();
        await p.locator("dialog[open]").waitFor();
        assert.ok(p.url().endsWith("import=" + source));
        if (source !== "crm")
          assert.equal(
            await p
              .locator("dialog[open]")
              .getByRole("button", { name, exact: true })
              .getAttribute("aria-pressed"),
            "true",
          );
        await p.keyboard.press("Escape");
        await btn("Central").click();
        await p.getByLabel("Pedido acompanhado").waitFor();
        assert.equal(
          await p.getByLabel("Pedido acompanhado").inputValue(),
          "1",
        );
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await btn("Abrir menu").click();
      await btn("Warehouse").click();
      await p.locator(".lg-row").first().waitFor();
      await btn("Abrir menu").click();
      await p.keyboard.press("Escape");
      await btn("Abrir menu").waitFor();
      await btn("Abrir menu").click();
    }
    await btn("Sair").click();
    await p.getByLabel("Chave de acesso").waitFor();
    assert.equal(await p.getByLabel("Chave de acesso").inputValue(), "");
    await p.close();
    console.log("Perfil verificado", u.role);
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
  await app.close();
}
