import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Problem, type Actor } from "../shared.ts";
import { base, seedBase } from "../server/base.ts";
import * as sales from "../server/sales.ts";
import * as wms from "../server/wms.ts";
import * as tms from "../server/tms.ts";
import * as fiscal from "../server/fiscal.ts";
import * as bi from "../server/bi.ts";
import * as batch from "../server/batches.ts";

const admin: Actor = { id: "ana", name: "Ana", role: "admin" };
const seller: Actor = { ...admin, role: "sales" };
const transport: Actor = { ...admin, role: "tms" };
const viewer: Actor = { ...admin, role: "viewer" };
const check = (code: number) => (e: unknown) =>
  e instanceof Problem && e.status === code;
const purchase = {
  city: "Curitiba",
  customer: "Distribuidor de teste",
  lines: [
    { productId: 1, qty: 3 },
    { productId: 1, qty: 2 },
    { productId: 2, qty: 4 },
  ],
};
function suite(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  base(db);
  for (const mod of [sales, wms, tms, fiscal, bi, batch]) mod.init(db);
  seedBase(db);
  sales.seed(db);
  wms.seed(db);
  tms.seed(db);
  const metrics = () => bi.read(db, viewer, "summary", { days: "30" }).totals;
  const detail = (id: number) =>
    batch.read(db, viewer, "detail", { id: String(id) }) as batch.BatchDetail;
  const list = (q: string) =>
    batch.read(db, viewer, "list", { q }) as batch.BatchList;
  function write(route: string, body: unknown, a: Actor = admin) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const res = batch.write(db, a, route, body);
      db.exec("COMMIT");
      return res;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function deliver(id: number) {
    wms.write(db, admin, "reserve", { id, version: 1 });
    wms.write(db, admin, "pick", { id, version: 2 });
    tms.write(db, admin, "ship", {
      id,
      version: 3,
      tracking: "EXP-" + id,
      carrier: "Rota teste",
      days: 1,
    });
    tms.write(db, admin, "deliver", {
      id,
      version: 4,
      proof: "Recebido na loja",
    });
  }
  return { db, metrics, detail, list, write, deliver };
}
test("Grupo · parcelas repetidas, entrega parcial e devoluções com reposição única", (t) => {
  const { db, metrics, detail, list, write, deliver } = suite(t);
  const before = metrics();
  const { id } = write("create", purchase, seller);
  const { lines, group } = detail(id);
  const total = 37500 * 5 + 26900 * 4;
  assert.equal(group.gross, total);
  assert.equal(group.units, 9);
  assert.equal(group.status, "Confirmado");
  assert.equal(metrics().cents, before.cents + total);
  assert.equal(metrics().orders, before.orders + 3);
  for (const q of ["teste", "AG-00001", "PV-00013", "COL-100", "LEI-200"])
    assert.equal(list(q).total, 1);
  assert.equal(list("inexistente").total, 0);
  assert.equal(new Set(lines.map((l) => l.id)).size, 3);
  const first = lines[0].id;
  const payload = {
    id: first,
    version: 5,
    qty: 2,
    reason: "Embalagens recebidas intactas.\n".repeat(6),
  };
  assert.throws(() => write("return", { ...payload, version: 1 }), check(409));
  deliver(first);
  assert.equal(detail(id).group.status, "Entrega parcial");
  assert.equal(metrics().stock, before.stock - 3);
  write("return", payload, transport);
  assert.equal(metrics().stock, before.stock - 1);
  assert.equal(metrics().reserved, before.reserved);
  assert.throws(() => write("return", payload), check(409));
  assert.throws(() => write("return", { ...payload, version: 6 }), check(409));
  assert.equal(metrics().stock, before.stock - 1);
  assert.equal(detail(id).group.net, total - 75000);
  assert.equal(detail(id).lines[0].returned, 2);
  assert.equal(detail(id).history[0].value, 75000);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) n FROM wms_moves WHERE orderId=? AND kind='receive'",
      )
      .get(first)!.n,
    1,
  );
  write("return", { ...payload, qty: 1, version: 6 });
  assert.equal(metrics().stock, before.stock);
  assert.equal(detail(id).history.length, 2);
  assert.equal(detail(id).lines[0].version, 7);
  sales.write(db, seller, "cancel", { id: lines[1].id, version: 1 });
  deliver(lines[2].id);
  assert.equal(detail(id).group.active, 2);
  assert.equal(detail(id).group.status, "Devolução parcial");
  assert.equal(detail(id).group.net, 26900 * 4);
  write("return", { ...payload, id: lines[2].id, qty: 4 });
  assert.equal(detail(id).group.status, "Devolvido");
  assert.equal(detail(id).group.net, 0);
  assert.equal(metrics().stock, before.stock);
  assert.equal(metrics().cents, before.cents + total - 75000);
});
test("Grupo · perfil, limites e rejeição de cadastro parcial", (t) => {
  const { db, metrics, write, list } = suite(t);
  const before = metrics();
  for (const actor of [viewer, transport])
    assert.throws(() => write("create", purchase, actor), check(403));
  for (const actor of [viewer, seller])
    assert.throws(() => write("return", {}, actor), check(403));
  assert.throws(() => batch.read(db, transport, "catalog", {}), check(403));
  assert.throws(
    () => batch.read(db, { ...viewer, role: "lab" }, "list", {}),
    check(403),
  );
  assert.throws(
    () => write("create", { ...purchase, lines: purchase.lines.slice(0, 1) }),
    check(400),
  );
  assert.throws(
    () =>
      write("create", {
        ...purchase,
        lines: [...purchase.lines, { productId: 500, qty: 1 }],
      }),
    check(404),
  );
  assert.equal(list("").total, 0);
  assert.deepEqual(before, metrics());
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM sales_clients WHERE name=?")
      .get(purchase.customer)!.n,
    0,
  );
  const payload = { id: 11, version: 1, qty: 1, reason: "Produto conferido" };
  assert.throws(() => write("return", payload), check(409));
  batch.seed(db);
  batch.seed(db);
  assert.equal(list("").total, 1);
  assert.equal(list("").items[0].status, "Entrega parcial");
  assert.deepEqual(before, metrics());
  assert.throws(() => write("return", { ...payload, qty: -1 }), check(400));
  db.exec("UPDATE products SET stock=100000000 WHERE id=3");
  assert.throws(() => write("return", payload), check(409));
  assert.equal(db.prepare("SELECT count(*) n FROM batch_returns").get()!.n, 0);
});

test("Grupo · repetição de comandos por HTTP preserva a venda e a entrada no estoque", async (t) => {
  const { buildApp } = await import("../server/app.ts");
  const app = await buildApp({ demo: true });
  t.after(() => app.close());
  const post = async (
    route: string,
    body: object,
    key: string,
    status = 200,
  ) => {
    const r = await app.inject({
      method: "POST",
      url: "/api/batches/" + route,
      headers: { "idempotency-key": key },
      payload: body,
    });
    assert.equal(r.statusCode, status, r.body);
    return r.json();
  };
  const quantities = async () =>
    (await app.inject("/api/bi/summary?days=30")).json().totals;
  const before = await quantities();
  const draft = await post("create", purchase, "group-request");
  assert.deepEqual(await post("create", purchase, "group-request"), draft);
  await post("create", { ...purchase, city: "Colombo" }, "group-request", 409);
  assert.equal((await quantities()).orders, before.orders + 3);
  const payload = {
    id: 11,
    version: 1,
    qty: 1,
    reason: "Retorno confirmado pela equipe",
  };
  const [r1, r2] = await Promise.all([
    post("return", payload, "return-attempt"),
    post("return", payload, "return-attempt"),
  ]);
  assert.deepEqual(r1, r2);
  await post("return", payload, "return-stale", 409);
  assert.equal((await quantities()).stock, before.stock + 1);
  const info = (
    await app.inject("/api/batches/detail?id=1")
  ).json<batch.BatchDetail>();
  assert.equal(info.historyTotal, 1);
  assert.equal(info.group.returned, 1);
});
