import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { base, seedBase } from "../server/base.ts";
import * as fiscal from "../server/fiscal.ts";
import { init, read, write } from "../server/bi.ts";
import { Problem, type Actor } from "../shared.ts";
const admin: Actor = { id: "adm", name: "Ana", role: "admin" },
  viewer: Actor = { ...admin, role: "viewer" };
function open() {
  const db = new DatabaseSync(":memory:");
  base(db);
  fiscal.init(db);
  init(db);
  return db;
}
const code = (n: number) => (e: unknown) =>
  e instanceof Problem && e.status === n;
test("Indicadores por período, exclusão de cancelados e estado atual de estoque", () => {
  const db = open();
  try {
    const zero = read(db, viewer, "summary", {});
    assert.deepEqual(zero.totals, {
      orders: 0,
      cents: 0,
      shipped: 0,
      delivered: 0,
      stock: 0,
      reserved: 0,
      notes: 0,
      unchecked: 0,
    });
    seedBase(db);
    fiscal.seed(db);
    const summary = read(db, viewer, "summary", {});
    assert.equal(summary.totals.orders, 12);
    assert.equal(summary.totals.reserved, 21);
    assert.equal(summary.totals.delivered, 2);
    assert.equal(summary.totals.shipped, 2);
    assert.equal(
      summary.totals.cents,
      db.prepare("SELECT sum(qty*unitCents) n FROM orders").get()!.n,
    );
    assert.equal(
      summary.totals.unchecked,
      db
        .prepare("SELECT count(*) n FROM fiscal_notes WHERE status!='checked'")
        .get()!.n,
    );
    const day = read(db, admin, "summary", { days: "1" });
    assert.equal(day.totals.orders, 5);
    db.prepare("UPDATE orders SET status='cancelled' WHERE id=1").run();
    assert.equal(
      read(db, admin, "summary", { days: "1" }).totals.cents,
      day.totals.cents - 150000,
    );
    assert.throws(() => read(db, viewer, "summary", { days: "0" }), code(400));
    assert.throws(
      () => read(db, { ...admin, role: "wms" }, "summary", {}),
      code(403),
    );
  } finally {
    db.close();
  }
});
const input = {
  source: "enterprise",
  version: 0,
  content:
    '\ufeff"Pedido";"Cliente";"Data";"Vencimento";"Total (R$)";"Saldo (R$)";"Situação"\r\n"PV-777";"Cliente; sigiloso";"01/01";"02/01";"155.55";"14.5";"faturada"\r\n"PV-778";"Outro";"01/01";"02/01";"10";"0";"aberta"',
};
test("Enterprise preserva centavos, aplica versão e persiste somente agregados", () => {
  const db = open();
  try {
    assert.throws(() => write(db, viewer, "import", input), code(403));
    write(db, admin, "import", input);
    assert.throws(() => write(db, admin, "import", input), code(409));
    const second = { ...input, version: 1 };
    for (const content of [
      input.content.replace("14.5", "156"),
      input.content.replace("155.55", "1.000"),
      input.content.replace("PV-778", "PV-777"),
      "cabecalho",
    ])
      assert.throws(
        () => write(db, admin, "import", { ...second, content }),
        code(400),
      );
    assert.equal(write(db, admin, "import", second).version, 2);
    const feed = read(db, viewer, "summary", {}).feeds.enterprise!;
    assert.equal(feed.cents, 15555);
    assert.equal(feed.dueCents, 1450);
    assert.equal(feed.total, 2);
    assert.equal(feed.open, 1);
    assert.doesNotMatch(
      JSON.stringify(db.prepare("SELECT * FROM bi_feeds").all()),
      /sigiloso|PV-777/,
    );
  } finally {
    db.close();
  }
});
test("Tickets v1 conta críticos ativos, confere envelope e descarta referências", () => {
  const db = open();
  try {
    const envelope = {
      schemaVersion: 1,
      source: "edy-helpdesk",
      generatedAt: new Date().toISOString(),
      dataset: "Tickets",
      recordCount: 3,
      records: ["New", "Closed", "InProgress"].map((status, i) => ({
        ticketCode: "HD-" + i,
        status,
        priority: i === 2 ? "High" : "Critical",
        requesterRef: "usr_privado",
      })),
    };
    const sample = {
      source: "helpdesk",
      version: 0,
      content: JSON.stringify(envelope),
    };
    for (const patch of [
      { dataset: "SLAs" },
      { schemaVersion: 2 },
      { recordCount: 2 },
      { records: Array(3).fill(envelope.records[0]) },
    ])
      assert.throws(
        () =>
          write(db, admin, "import", {
            ...sample,
            content: JSON.stringify({ ...envelope, ...patch }),
          }),
        code(400),
      );
    write(db, admin, "import", sample);
    const feed = read(db, viewer, "summary", {}).feeds.helpdesk!;
    assert.equal(feed.open, 2);
    assert.equal(feed.critical, 1);
    assert.equal(feed.total, 3);
    assert.doesNotMatch(
      JSON.stringify(db.prepare("SELECT * FROM bi_feeds").all()),
      /usr_privado|HD-/,
    );
  } finally {
    db.close();
  }
});
