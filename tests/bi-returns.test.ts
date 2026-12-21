import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import type { Actor } from "../shared.ts";
import { base, seedBase } from "../server/base.ts";
import * as tms from "../server/tms.ts";
import * as wms from "../server/wms.ts";
import * as fiscal from "../server/fiscal.ts";
import * as bi from "../server/bi.ts";
import * as batches from "../server/batches.ts";

const viewer: Actor = { id: "visor", name: "Lia", role: "viewer" };
const transport: Actor = { id: "log", name: "Caio", role: "tms" };
function fixture(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  base(db);
  for (const mod of [wms, tms, fiscal, bi, batches]) mod.init(db);
  seedBase(db);
  wms.seed(db);
  tms.seed(db);
  batches.seed(db);
  function receive(version: number, qty = 1) {
    batches.write(db, transport, "return", {
      id: 11,
      version,
      qty,
      reason: "Conferência privada na doca",
    });
  }
  const summary = (days = "7") => bi.read(db, viewer, "summary", { days });
  return { db, receive, summary };
}

test("Intelligence preserva o bruto e o preço da parcela em devoluções sucessivas", (t) => {
  const { db, receive, summary } = fixture(t);
  const before = summary();
  const gross = before.totals.cents;
  assert.deepEqual(before.physical, {
    grossCents: gross,
    returnedCents: 0,
    returnedUnits: 0,
    netCents: gross,
  });
  db.exec("UPDATE products SET cents=125000 WHERE id=3");
  receive(1);
  assert.equal(summary().physical.netCents, gross - 130000);
  receive(2, 2);
  const after = summary();
  assert.equal(after.totals.orders, before.totals.orders);
  assert.equal(after.totals.cents, gross);
  assert.equal(after.totals.stock, before.totals.stock + 3);
  assert.equal(
    after.timeline.reduce((n, b) => n + b.cents, 0),
    gross,
  );
  assert.deepEqual(after.physical, {
    grossCents: gross,
    returnedCents: 390000,
    returnedUnits: 3,
    netCents: gross - 390000,
  });
  assert.doesNotMatch(JSON.stringify(after), /privada|Caio/);
});

test("Intelligence aplica o período pela criação da parcela e ignora cancelamentos e devoluções futuras", (t) => {
  const { db, receive, summary } = fixture(t);
  const gross = summary().totals.cents;
  db.exec("UPDATE orders SET status='cancelled' WHERE id=1");
  receive(1);
  const day = summary("1");
  assert.equal(day.physical.returnedUnits, 0);
  assert.equal(day.physical.netCents, day.totals.cents);
  assert.equal(summary("30").physical.netCents, gross - 150000 - 130000);
  db.exec("UPDATE batch_returns SET at=at+86400000");
  assert.equal(summary().physical.netCents, gross - 150000);
});
