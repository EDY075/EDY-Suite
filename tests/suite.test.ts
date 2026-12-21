import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { randomUUID } from "node:crypto";
import { buildApp } from "../server/app.ts";
import { orderNo, type Role, type Product, type Order } from "../shared.ts";

const order = { customer: "Rede Sul", city: "Pelotas", qty: 3, productId: 1 };

async function fixture(t: TestContext, auth = false) {
  const users = (["sales", "viewer", "wms", "tms", "admin"] as const).map(
    (role) => ({ role, id: role, name: role, token: randomUUID() }),
  );
  const app = await buildApp(auth ? { fixtures: true, users } : { demo: true });
  t.after(() => app.close());
  const client = (role?: Role) => {
    const authToken = users.find((u) => u.role === role)?.token;
    const headers: Record<string, string> = authToken
      ? { authorization: "Bearer " + authToken }
      : {};
    const request = async (
      path: string,
      code: number,
      body?: object,
      key?: string,
    ) => {
      const r = await app.inject({
        url: "/api/" + path,
        method: body ? "POST" : "GET",
        payload: body,
        headers: key ? { ...headers, "idempotency-key": key } : headers,
      });
      assert.equal(r.statusCode, code, path + " · " + r.body.slice(0, 250));
      return r.json();
    };
    return {
      get: (path: string, code = 200) => request(path, code),
      post: (
        path: string,
        body: object,
        code = 200,
        key: string = randomUUID(),
      ) => request(path, code, body, key),
    };
  };
  return client;
}

test("Pedido, estoque, transporte, tarefa de ocorrência e BI compartilham o mesmo documento", async (t) => {
  const { get, post } = (await fixture(t))();
  const totals = async () => (await get("bi/summary?days=30")).totals;
  const before = await totals();
  const { id, version } = await post("sales/create", order);
  assert.equal(version, 1);
  const stage = async (
    path: string,
    version: number,
    status: Order["status"],
    extra = {},
  ) => {
    const result = await post(path, { id, version, ...extra });
    assert.deepEqual(result, { id, version: version + 1, status });
  };
  await stage("wms/reserve", 1, "reserved");
  assert.equal((await totals()).reserved, before.reserved + order.qty);
  assert.equal((await totals()).stock, before.stock);
  await stage("wms/pick", 2, "picked");
  const transport = { carrier: "Via Sul", days: 2, tracking: "VIA-662" };
  await stage("tms/ship", 3, "shipped", transport);
  assert.equal((await totals()).reserved, before.reserved);
  assert.equal((await totals()).stock, before.stock - order.qty);
  const incident = { id, version: 4, kind: "incident", note: "Atraso na rota" };
  const key = randomUUID();
  const result = await post("tms/event", incident, 200, key);
  assert.deepEqual(await post("tms/event", incident, 200, key), result);
  const current = await get("hub/overview?id=" + id);
  assert.equal(current.order.status, "shipped");
  assert.equal(current.transport.tracking, transport.tracking);
  const tasks = current.tasks.filter((task: { title: string }) =>
    task.title.includes(orderNo(id)),
  );
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].area, "tms");
  const task = { id: tasks[0].id, version: tasks[0].version };
  await post("hub/finish", task);
  await post("hub/finish", task, 409);
  const proof = "Recebido pela portaria";
  await stage("tms/deliver", 5, "delivered", { proof });
  const history = await get("tms/history?id=" + id);
  assert.equal(history.shipment.proof, proof);
  assert.deepEqual(
    history.events.map((event: { kind: string }) => event.kind),
    ["deliver", "incident", "ship"],
  );
  const final = await totals();
  assert.equal(final.orders, before.orders + 1);
  assert.equal(final.delivered, before.delivered + 1);
  assert.equal(final.cents, before.cents + 37500 * order.qty);
  assert.equal((await get("hub/overview?id=" + id)).order.status, "delivered");
});

test("Repetições e disputas de versão não duplicam pedidos nem comprometem o saldo", async (t) => {
  const { get, post } = (await fixture(t))();
  const key = randomUUID();
  const [a, b] = await Promise.all([
    post("sales/create", order, 200, key),
    post("sales/create", order, 200, key),
  ]);
  assert.deepEqual(a, b);
  await post("sales/create", { ...order, qty: 7 }, 409, key);
  await post("wms/reserve", a, 409, key);
  assert.equal((await get("sales/list?q=Rede%20Sul")).total, 1);
  const product = async (): Promise<Product> =>
    (await get("sales/list")).products.find(
      (p: Product) => p.id === order.productId,
    );
  const before = await product();
  await Promise.all([post("wms/reserve", a), post("wms/reserve", a, 409)]);
  assert.equal((await product()).reserved, before.reserved + order.qty);
  await post("sales/cancel", a, 409);
  await post("wms/release", { id: a.id, version: 2 });
  assert.equal((await product()).reserved, before.reserved);
  const large = await post("sales/create", { ...order, qty: before.stock + 1 });
  await post("wms/reserve", large, 409);
  assert.equal((await product()).reserved, before.reserved);
  assert.equal(
    (await get("hub/overview?id=" + large.id)).order.status,
    "confirmed",
  );
});

test("Perfis e assistente usam permissões por área e tarefas exigem comando separado", async (t) => {
  const client = await fixture(t, true);
  await client().get("session", 401);
  const viewer = client("viewer"),
    wms = client("wms"),
    sales = client("sales");
  assert.equal((await viewer.get("session")).actor.role, "viewer");
  await viewer.get("lab/list", 403);
  await viewer.post("sales/create", order, 403);
  await sales.post("wms/reserve", { id: 1, version: 1 }, 403);
  await sales.post("sales/send", { id: 1, version: 1 }, 403);
  await wms.get("sales/list", 403);
  await wms.post("hub/ask", { text: "Notas fiscais em conferência" }, 403);
  await wms.post("hub/task", { area: "sales", title: "Revisar pedido" }, 403);
  const before = await wms.get("hub/overview");
  assert.deepEqual(before.records, []);
  const answer = await wms.post("hub/ask", {
    text: "Consultar estoque de COL-100",
  });
  assert.equal(answer.area, "wms");
  assert.equal(answer.facts.length, 1);
  assert.match(answer.facts[0], /COL-100/);
  assert.deepEqual((await wms.get("hub/overview")).tasks, before.tasks);
  const body = { title: answer.draft, area: answer.area };
  await viewer.post("hub/task", body, 403);
  const { id } = await wms.post("hub/task", body);
  const has = (task: { id: number }) => task.id === id;
  assert.ok((await wms.get("hub/overview")).tasks.some(has));
  assert.ok(!(await sales.get("hub/overview")).tasks.some(has));
  await wms.post("hub/finish", { id, version: 1 });
  const pv = await sales.post("hub/ask", { text: "Onde está o PV-00001?" });
  assert.equal(pv.facts.length, 1);
  assert.match(pv.facts[0], /PV-00001.*Horizonte Distribuição/);
  assert.deepEqual(
    (await sales.post("hub/ask", { text: "Onde está o PV-89000?" })).facts,
    [],
  );
});

test("Importação do CRM preserva apenas dados necessários e rejeita lote inválido", async (t) => {
  const { get, post } = (await fixture(t))();
  const csv =
    "\uFEFFnome,cidade,email\r\nRede Sul,Pelotas,ficticio@example.org\r\n";
  const clients = async () =>
    (await get("sales/list")).clients.filter(
      (v: { name: string }) => v.name === "Rede Sul",
    );
  await post("sales/import", { csv: csv + "Sem cidade,,\r\n" }, 400);
  assert.deepEqual(await clients(), []);
  assert.equal((await post("sales/import", { csv })).added, 1);
  assert.equal((await post("sales/import", { csv })).added, 0);
  assert.deepEqual(await clients(), [{ name: "Rede Sul", city: "Pelotas" }]);
});

test("Prévia não grava operação e vínculo divergente abre apenas uma tarefa fiscal", async (t) => {
  const { readFileSync } = await import("node:fs");
  const xml = readFileSync(
    new URL("../public/exemplo-nfe.xml", import.meta.url),
    "utf8",
  );
  const { get, post } = (await fixture(t))();
  const before = await get("hub/overview");
  const key = randomUUID();
  const payload = { xml, orderId: 1 };
  const preview = await post("fiscal/preview", payload, 200, key);
  assert.deepEqual(preview.issues, []);
  assert.deepEqual((await get("hub/overview")).records, before.records);
  const note = await post("fiscal/import", payload, 200, key);
  assert.equal(note.status, "pending");
  const link = (version: number, orderId: number) =>
    post("fiscal/review", { action: "link", id: note.id, version, orderId });
  assert.equal((await link(1, 2)).status, "divergent");
  assert.equal((await link(2, 1)).status, "pending");
  assert.equal((await link(3, 2)).status, "divergent");
  const tasks = (await get("hub/overview")).tasks.filter(
    (task: { source: string }) => task.source === "Fiscal #" + note.id,
  );
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].area, "fiscal");
});

test("Consultas nominais e fila administrativa preservam o escopo", async (t) => {
  const client = await fixture(t, true);
  const admin = client("admin");
  const { id } = await admin.post("hub/task", {
    area: "hub",
    title: "Acompanhar integração",
  });
  const has = (task: { id: number }) => task.id === id;
  for (const role of ["viewer", "sales", "wms", "tms"] as const) {
    assert.ok(!(await client(role).get("hub/overview")).tasks.some(has));
  }
  assert.ok((await admin.get("hub/overview")).tasks.some(has));
  await admin.post("hub/finish", { id, version: 1 });
  assert.ok((await admin.get("hub/overview?done=1")).tasks.some(has));
  const { post } = client("sales");
  const result = await post("hub/ask", {
    text: "Pedidos do cliente Horizonte",
  });
  assert.ok(result.facts.length > 0);
  for (const s of result.facts) assert.match(s, /Horizonte/);
  const other = await post("hub/ask", {
    text: "Pedidos do cliente Inexistente",
  });
  assert.deepEqual(other.facts, []);
});
test("Consultas de operação filtram por destino, SKU e rastreio", async (t) => {
  const { post } = (await fixture(t))();
  const ask = (text: string) => post("hub/ask", { text });
  assert.match(
    (await ask("O que está em rota para Fortaleza?")).facts[0],
    /PV-00009.*Fortaleza.*EXP-7109/,
  );
  assert.deepEqual((await ask("O que está em rota para Santos?")).facts, []);
  assert.equal((await ask("Quais entregas estão em atraso?")).facts.length, 1);
  assert.equal((await ask("Rastreio EXP-7110")).facts.length, 1);
  assert.equal(
    (await ask("Onde estão os coletores na prateleira?")).facts.length,
    1,
  );
  assert.match(
    (await ask("Quais os pedidos do cliente PatIO Sul?")).facts[0],
    /Pátio Sul/,
  );
  assert.match(
    (await ask("Conferência fiscal da NF-e 4102")).facts[0],
    /Divergente/,
  );
});
