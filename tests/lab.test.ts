import { strict as assert } from "node:assert";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { base, seedBase } from "../server/base.ts";
import { init, seed, read, write, type LabRow } from "../server/lab.ts";
import { Problem, type Actor } from "../shared.ts";
const user: Actor = { id: "operador", name: "Maria", role: "lab" };
const ctx = { company: "01", branch: "01" };
const version = ({
  company,
  branch,
  id,
  version,
  customerVersion,
  skuVersion,
}: LabRow) => ({ company, branch, id, version, customerVersion, skuVersion });
const fails = (n: number) => (e: unknown) =>
  e instanceof Problem && e.status === n;
function setup() {
  const db = new DatabaseSync(":memory:");
  base(db);
  seedBase(db);
  init(db);
  seed(db);
  return db;
}
test("Lab · cabeçalho e item gerados sem alterar a compra ou o estoque", () => {
  const db = setup();
  try {
    const orders = db.prepare("select * from orders").all(),
      products = db.prepare("select * from products").all();
    const row = read(db, user, "list", ctx).items[0];
    const r = write(db, user, "simulate", version(row));
    assert.equal(r.payload.SC6[0].C6_PRCVEN, "375.00");
    assert.equal(r.payload.totalCentavos, 150000);
    assert.match(r.receipt!, /^SIM-LAB-/);
    assert.equal(write(db, user, "simulate", version(row)).receipt, r.receipt);
    assert.equal(
      read(db, user, "list", { ...ctx, tab: "history", q: r.receipt! }).total,
      1,
    );
    assert.deepEqual(db.prepare("select * from orders").all(), orders);
    assert.deepEqual(db.prepare("select * from products").all(), products);
  } finally {
    db.close();
  }
});
test("Lab · correção de divergência, concorrência, separação de filiais e versão congelada", () => {
  const db = setup();
  try {
    const scopes = { ...ctx, branch: "02" };
    const row = read(db, user, "list", { ...scopes, tab: "issues" }).items[0];
    assert.throws(() => write(db, user, "simulate", version(row)), fails(409));
    const values = {
      ...version(row),
      client: "0009",
      store: "03",
      product: "GT-80",
    };
    const mapped = write(db, user, "map", values);
    assert.equal(mapped.issues.length, 0);
    assert.throws(() => write(db, user, "map", values), fails(409));
    const r = write(db, user, "simulate", version(mapped));
    assert.equal(read(db, user, "list", { ...ctx, tab: "history" }).total, 0);
    const altered = write(db, user, "map", {
      ...values,
      ...version(mapped),
      client: "0010",
    });
    assert.equal(altered.snapshot?.SC5.C5_CLIENTE, "0009");
    assert.equal(altered.receipt, r.receipt);
    assert.ok(altered.issues.length > 0);
    assert.throws(
      () => write(db, user, "simulate", version(altered)),
      fails(409),
    );
    assert.equal(
      read(db, user, "list", { ...scopes, tab: "issues", q: r.receipt! }).total,
      1,
    );
  } finally {
    db.close();
  }
});
test("Lab · sem acesso de escrita, código inválido e pedido cancelado são recusados", () => {
  const db = setup();
  try {
    const row = read(db, user, "list", ctx).items[0];
    assert.throws(
      () => write(db, { ...user, role: "viewer" }, "simulate", version(row)),
      fails(403),
    );
    assert.throws(
      () =>
        write(db, user, "map", {
          ...version(row),
          client: "0009",
          store: "03",
          product: 'A"B',
        }),
      fails(400),
    );
    db.prepare(
      "update orders set status='cancelled',version=version+1 where id=?",
    ).run(row.id);
    assert.throws(() => write(db, user, "simulate", version(row)), fails(409));
    const changed = read(db, user, "list", ctx).items[0];
    assert.throws(
      () => write(db, user, "simulate", version(changed)),
      fails(409),
    );
  } finally {
    db.close();
  }
});
