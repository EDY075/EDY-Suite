import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { buildApp } from "../server/app.ts";
import type { Actor } from "../shared.ts";
function client(app: Awaited<ReturnType<typeof buildApp>>, cookie = "") {
  return async function request(path: string, payload?: object, status = 200) {
    const r = await app.inject({
      url: "/api/" + path,
      method: payload ? "POST" : "GET",
      payload,
      headers: {
        cookie,
        host: "localhost:80",
        origin: "http://localhost:80",
        "idempotency-key": randomUUID(),
      },
    });
    assert.equal(r.statusCode, status, path + " " + r.body.slice(0, 180));
    return r.json();
  };
}
async function settle(call: ReturnType<typeof client>, id: string) {
  for (let i = 0; i < 160; i++) {
    const jobs = await call("hub/jobs");
    const row = jobs.find((j: { id: string }) => j.id === id);
    if (row && row.state !== "queued") return row;
    await delay(110);
  }
  throw Error("Execução não terminou.");
}
test("Assistente separa consulta e confirmação, rejeita troca de parâmetros e preserva versões", async (t) => {
  const app = await buildApp({ demo: true });
  t.after(() => app.close());
  const call = client(app);
  const prepare = async () =>
    (await call("hub/prepare", { text: "Reservar PV-00001" })).proposal;
  const a = await prepare(),
    b = await prepare();
  assert.deepEqual(await call("hub/jobs"), []);
  await call("hub/confirm", { id: a.id, body: { id: 2 } }, 400);
  const order = async () => (await call("hub/overview?id=1")).order;
  assert.equal((await order()).status, "confirmed");
  for (const job of [a, a, b]) await call("hub/confirm", { id: job.id });
  assert.equal((await settle(call, a.id)).state, "done");
  assert.equal((await settle(call, b.id)).state, "error");
  assert.equal((await order()).status, "reserved");
  assert.equal((await call("hub/jobs")).length, 2);
});
test("Fila persiste após reinício e separa perfis, operadores e empresas", async (t) => {
  mkdirSync(".cache", { recursive: true });
  const dir = mkdtempSync(".cache/jobs-");
  const users = ["ana", "bia", "rui", "leo"].map((id, i) => ({
    id,
    name: id,
    role: (i === 3 ? "viewer" : "admin") as Actor["role"],
    tenant: i === 2 ? "filial" : undefined,
    token: randomUUID(),
  }));
  const opt = { file: dir + "/suite.db", fixtures: true, users };
  let app = await buildApp(opt);
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function login(i: number) {
    const r = await app.inject({
      url: "/api/auth/login",
      method: "POST",
      payload: { token: users[i].token },
    });
    return client(app, String(r.headers["set-cookie"]).split(";")[0]);
  }
  const ana = await login(0);
  const { id } = (
    await ana("hub/prepare", {
      text: "Criar tarefa em Fiscal: conferir fatura",
    })
  ).proposal;
  for (const i of [1, 2, 3]) {
    const other = await login(i);
    await other("hub/confirm", { id }, 404);
    assert.deepEqual(await other("hub/jobs"), []);
    if (i === 3)
      await other("hub/prepare", { text: "Executar venda completa" }, 403);
  }
  await ana("hub/confirm", { id });
  await app.close();
  app = await buildApp(opt);
  const reopened = await login(0);
  assert.equal((await settle(reopened, id)).state, "done");
  assert.equal(
    (await reopened("hub/overview")).tasks.filter(
      (r: { title: string }) => r.title === "conferir fatura",
    ).length,
    1,
  );
  assert.deepEqual(await (await login(1))("hub/jobs"), []);
});
test("Agrupamento executado e interrupção sem criar uma venda", async (t) => {
  const app = await buildApp({ demo: true });
  t.after(() => app.close());
  const call = client(app);
  const send = async (text: string) => {
    const { id } = (await call("hub/prepare", { text })).proposal;
    await call("hub/confirm", { id });
    return id;
  };
  const a = await send("Executar venda completa em segundo plano");
  await call("hub/stop", { id: a });
  await call("hub/confirm", { id: a });
  const b = await send(
    "Criar pedido: Casa Aurora, Recife, 2 COL-100, 3 LEI-200",
  );
  const result = await settle(call, b);
  assert.equal(result.state, "done", result.message);
  assert.equal((await settle(call, a)).state, "cancelled");
  assert.deepEqual((await call("scenario/overview")).history, []);
});
test("Simulação autônoma continua sem janela aberta e preserva a recusa fiscal", async (t) => {
  const app = await buildApp({ demo: true });
  t.after(() => app.close());
  const call = client(app);
  const ids = [];
  for (const text of [
    "Executar venda completa com atraso",
    "Executar venda completa com divergência",
  ]) {
    const { id } = (await call("hub/prepare", { text })).proposal;
    ids.push(id);
    await call("hub/confirm", { id });
  }
  await delay(1200);
  assert.equal(
    (await call("hub/jobs")).filter(
      (j: { state: string }) => j.state === "queued",
    ).length,
    2,
  );
  const [a, b] = await Promise.all(ids.map((id) => settle(call, id)));
  assert.equal(a.state, "done");
  assert.equal(b.state, "review");
  const run = async (id: number) =>
    (await call("scenario/overview?id=" + id)).run;
  assert.equal((await run(a.link.run)).receivedCents, 150000);
  assert.equal((await run(b.link.run)).next, "fiscal");
  assert.equal((await run(b.link.run)).tracking, null);
});
