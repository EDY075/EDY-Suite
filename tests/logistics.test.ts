import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import * as w from "../server/wms.ts";
import * as t from "../server/tms.ts";
import { base, seedBase } from "../server/base.ts";
import type { Actor } from "../shared.ts";
const actor: Actor = { id: "admin", name: "Operador", role: "admin" };
function start() {
  const db = new DatabaseSync(":memory:");
  base(db);
  w.init(db);
  t.init(db);
  seedBase(db);
  w.seed(db);
  t.seed(db);
  return db;
}
test("Reserva, liberação, separação e entrega mantêm saldos e histórico", () => {
  const db = start();
  try {
    const saldo = () =>
      Object.values(
        db.prepare("SELECT stock,reserved FROM products WHERE id=1").get()!,
      );
    const op = (name: string, version: number) =>
      w.write(db, actor, name, { id: 1, version });
    op("reserve", 1);
    assert.deepEqual(saldo(), [92, 4]);
    assert.throws(() => op("reserve", 1), { status: 409 });
    op("release", 2);
    assert.deepEqual(saldo(), [92, 0]);
    op("reserve", 3);
    op("pick", 4);
    assert.deepEqual(saldo(), [92, 4]);
    assert.throws(() => op("release", 5), { status: 409 });
    const ship = (tracking: string) =>
      t.write(db, actor, "ship", {
        id: 1,
        version: 5,
        tracking,
        days: 2,
        carrier: "Via Sul",
      });
    assert.throws(() => ship("exp-7109"), { status: 409 });
    ship("abc-567");
    assert.deepEqual(saldo(), [88, 0]);
    assert.throws(() => ship("xyz-567"), { status: 409 });
    const shipped = t.read(db, actor, "orders", {
      q: "abc-567",
      status: "shipped",
    });
    assert.ok("total" in shipped);
    assert.equal(shipped.total, 1);
    t.write(db, actor, "event", {
      id: 1,
      version: 6,
      kind: "incident",
      note: "Atraso na coleta",
    });
    const deliver = (proof: string) =>
      t.write(db, actor, "deliver", { id: 1, version: 7, proof });
    assert.throws(() => deliver(" "), { status: 400 });
    assert.equal(deliver("Recebida na doca").status, "delivered");
    const history = t.read(db, actor, "history", { id: "1" });
    assert.deepEqual(
      history.events?.map((e) => e.kind),
      ["deliver", "incident", "ship"],
    );
    assert.equal(history.shipment?.proof, "Recebida na doca");
    assert.equal(w.read(db, actor, "history", { q: "PV-00001" }).total, 5);
    assert.deepEqual(saldo(), [88, 0]);
  } finally {
    db.close();
  }
});
test("Estoque insuficiente, acesso restrito e entrada concorrente", () => {
  const db = start();
  try {
    db.exec("UPDATE products SET stock=1 WHERE id=1");
    assert.throws(() => w.write(db, actor, "reserve", { id: 1, version: 1 }), {
      status: 409,
    });
    const data = {
      sku: "Sku-42",
      name: "Etiqueta",
      location: "B-12",
      qty: 0,
      cents: 25,
    };
    assert.throws(
      () => w.write(db, { ...actor, role: "viewer" }, "create", data),
      { status: 403 },
    );
    assert.throws(() => t.write(db, { ...actor, role: "wms" }, "ship", {}), {
      status: 403,
    });
    const product = w.write(db, actor, "create", data);
    assert.throws(
      () => w.write(db, actor, "create", { ...data, sku: "SKU-42" }),
      { status: 409 },
    );
    const receive = (qty: number) =>
      w.write(db, actor, "receive", { ...product, qty, note: "Compra" });
    assert.throws(() => receive(0), { status: 400 });
    receive(20);
    assert.throws(() => receive(20), { status: 409 });
    assert.equal(
      w.read(db, actor, "products", { q: "SKU-42" }).items[0].stock,
      20,
    );
  } finally {
    db.close();
  }
});
