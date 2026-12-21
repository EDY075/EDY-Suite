import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { generateSecret, generateSync } from "otplib";
import { buildApp, userSchema } from "../server/app.ts";
import { openStores } from "../server/tenants.ts";
const profiles = ["matriz", "filial", "leitor"].map((id, i) => ({
  id,
  name: id,
  token: randomUUID(),
  role: i === 2 ? ("viewer" as const) : ("admin" as const),
  ...(i ? { tenant: "sul" } : {}),
}));
function temporary() {
  mkdirSync(".cache", { recursive: true });
  return mkdtempSync(".cache/empresas-");
}
test("Empresas isolam a mesma numeração, pedidos, tarefas, assistente, auditoria e login após reabertura", async (t) => {
  const dir = temporary();
  const options = {
    file: join(dir, "suite.db"),
    fixtures: true,
    users: profiles,
  };
  let app = await buildApp(options);
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function login(i: number) {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { token: profiles[i].token },
    });
    assert.equal(response.statusCode, 200);
    return String(response.headers["set-cookie"]).split(";")[0];
  }
  function api(cookie: string) {
    return async (path: string, payload?: object, status = 200) => {
      const response = await app.inject({
        method: payload ? "POST" : "GET",
        url: path.startsWith("/") ? path : "/api/" + path,
        headers: {
          cookie,
          origin: "http://localhost:80",
          host: "localhost:80",
          "idempotency-key": "test-command-" + path.split("/").pop(),
        },
        payload,
      });
      assert.equal(
        response.statusCode,
        status,
        path + " " + response.body.slice(0, 90),
      );
      return path === "/metrics" ? response.body : response.json();
    };
  }
  const a = api(await login(0)),
    b = api(await login(1)),
    c = api(await login(2));
  const order = (customer: string) => ({
    customer,
    city: "Curitiba",
    lines: [
      { productId: 1, qty: 2 },
      { productId: 2, qty: 3 },
    ],
  });
  const one = await a("batches/create", order("Comercial Aurora"));
  const two = await b("batches/create", order("Comercial Boreal"));
  assert.deepEqual(one, two);
  await a("hub/task", { title: "Apenas na sede", area: "hub" });
  assert.doesNotMatch(
    JSON.stringify(await b("hub/overview")),
    /Apenas na sede/,
  );
  const text =
    "Onde está o PV-" + String(one.orderIds[0]).padStart(5, "0") + "?";
  assert.match(JSON.stringify(await a("hub/ask", { text })), /Aurora/);
  assert.match(JSON.stringify(await b("hub/ask", { text })), /Boreal/);
  await c("ops/overview", undefined, 403);
  await c("/metrics", undefined, 403);
  assert.match(await a("/metrics"), /edy_suite_pending/);
  assert.equal((await a("ops/overview")).stats.errors, 0);
  const local = await b("ops/overview");
  assert.equal(local.tenant, "sul");
  assert.ok(local.stats.errors > 0);
  await b("auth/logout", {});
  const logs = (await a("ops/overview")).events;
  assert.deepEqual(
    logs.map((e: { actor: string }) => e.actor),
    ["matriz"],
  );
  await app.close();
  app = await buildApp(options);
  const other = api(await login(1));
  const res = JSON.stringify(await other("batches/list"));
  assert.match(res, /Boreal/);
  assert.doesNotMatch(res, /Aurora/);
  assert.ok(
    (await other("ops/overview")).events.some(
      (e: { actor: string; kind: string }) =>
        e.actor === "filial" && e.kind === "logout",
    ),
  );
});
test("Origem segura exige MFA e protege a sessão contra uma aba com ator antigo", async (t) => {
  const origin = "https://suite.example.test",
    host = new URL(origin).host;
  await assert.rejects(buildApp({ origin, users: profiles }), /segundo fator/);
  const totp = generateSecret(),
    token = randomUUID();
  const app = await buildApp({
    origin,
    users: [{ ...profiles[0], token, totp }],
  });
  t.after(() => app.close());
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: { host, origin },
    payload: { token, code: generateSync({ secret: totp }) },
  });
  assert.equal(login.statusCode, 200);
  const issued = String(login.headers["set-cookie"]);
  assert.match(
    issued,
    /__Host-edy_session=.*HttpOnly; SameSite=Strict;.*Secure/,
  );
  const cookie = issued.split(";")[0];
  const logout = (site: string, actor: string) =>
    app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { host, origin: site, cookie, "x-edy-actor": actor },
      payload: {},
    });
  assert.equal(
    (await logout("https://outra.example.test", "matriz")).statusCode,
    403,
  );
  assert.equal((await logout(origin, "filial")).statusCode, 401);
  const check = () =>
    app.inject({ url: "/api/session", headers: { host, cookie } });
  assert.equal((await check()).statusCode, 200);
  assert.equal((await logout(origin, "matriz")).statusCode, 200);
  assert.equal((await check()).statusCode, 401);
});
test("Limites distinguem clientes do proxy cadastrado e desconsideram cabeçalho de origem direta", async (t) => {
  const origin = "https://suite.example.test",
    proxy = "192.0.2.2";
  const app = await buildApp({
    origin,
    proxy,
    users: [{ ...profiles[0], totp: generateSecret() }],
  });
  t.after(() => app.close());
  async function request(remoteAddress: string, client: string) {
    return (
      await app.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress,
        headers: { host: new URL(origin).host, origin, "x-real-ip": client },
        payload: {},
      })
    ).statusCode;
  }
  for (let i = 0; i < 12; i++) {
    assert.equal(await request(proxy, "192.0.2.5"), 401);
    assert.equal(await request("192.0.2.9", "192.0.2.6"), 401);
  }
  assert.equal(await request(proxy, "192.0.2.5"), 429);
  assert.equal(await request(proxy, "192.0.2.6"), 401);
  assert.equal(await request("192.0.2.9", "192.0.2.8"), 429);
});
test("Migra somente a matriz identificada e rejeita empresas ou metadados ausentes", (t) => {
  const dir = temporary(),
    file = join(dir, "suite.db");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const alter = (cmd: string) => {
    const db = new DatabaseSync(file);
    try {
      db.exec(cmd);
    } finally {
      db.close();
    }
  };
  const open = () => openStores(file, profiles, "private");
  assert.equal(
    userSchema.safeParse([{ ...profiles[0], tenant: "../filial" }]).success,
    false,
  );
  alter(
    "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);INSERT INTO settings VALUES('profile','private')",
  );
  open().close();
  const main = join(dir, "preservado.db");
  renameSync(file, main);
  assert.throws(open, /principal ausente/);
  renameSync(main, file);
  alter("DELETE FROM settings WHERE key='tenant'");
  assert.throws(open, /ambiente ou empresa/);
  alter("PRAGMA user_version=0;DELETE FROM settings");
  assert.throws(open, /ambiente ou empresa/);
  alter("DROP TABLE settings");
  assert.throws(open, /identificação/);
});
test("Assistente detalha grupos por referência e reserva o monitoramento à administração", async (t) => {
  const users = [
    ...profiles,
    {
      id: "caixa",
      name: "Operador",
      role: "wms" as const,
      token: randomUUID(),
    },
  ];
  const app = await buildApp({ users, fixtures: true });
  t.after(() => app.close());
  const ask = async (text: string, index = 0, status = 200) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/hub/ask",
      headers: { authorization: "Bearer " + users[index].token },
      payload: { text },
    });
    assert.equal(response.statusCode, status);
    return response.json();
  };
  assert.match(
    (await ask("Quais grupos têm entrega parcial?")).facts[0],
    /AG-00001.*Entrega parcial.*Líquido físico/,
  );
  assert.equal((await ask("Devoluções do PV-00011")).pv, 11);
  assert.equal((await ask("AG-00001")).pv, 5);
  assert.deepEqual((await ask("AG-00001 PV-00002")).facts, []);
  assert.deepEqual((await ask("AG-99999")).facts, []);
  assert.deepEqual((await ask("Quais foram as devoluções?")).facts, []);
  assert.match(
    (await ask("Como está a fila de envios?")).facts[0],
    /Envios pendentes/,
  );
  await ask("Monitoramento", 2, 403);
  await ask("Devoluções do PV-00011", 3, 403);
});

test("A matriz não aceita o nome reservado e o comercial recebe somente o catálogo necessário", async (t) => {
  assert.equal(
    userSchema.safeParse([{ ...profiles[0], tenant: "default" }]).success,
    false,
  );
  const app = await buildApp({ demo: true });
  t.after(() => app.close());
  const response = await app.inject("/api/sales/list");
  assert.deepEqual(Object.keys(response.json().products[0]).sort(), [
    "cents",
    "id",
    "name",
    "reserved",
    "sku",
    "stock",
  ]);
});
