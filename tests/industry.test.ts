import { test, type TestContext } from "node:test";
import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { base, seedBase } from "../server/base.ts";
import * as wms from "../server/wms.ts";
import * as industry from "../server/industry.ts";
import { Problem, type Actor } from "../shared.ts";

const actor: Actor = { id: "tester", name: "Equipe industrial", role: "wms" };
const viewer: Actor = { ...actor, role: "viewer" };
const refusal = (status: number) => (e: unknown) =>
  e instanceof Problem && e.status === status;
function setup(t: TestContext) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  base(db);
  wms.init(db);
  industry.init(db);
  seedBase(db);
  industry.seed(db);
  const write = (route: string, data: unknown) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = industry.write(db, actor, route, data);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  return {
    db,
    write,
    read: (q: Record<string, string> = {}) =>
      industry.read(db, viewer, "board", q),
    plan: (qty = 4, center = "A", sku = "COL-100") =>
      write("plan", { sku, qty, center }),
    stock: () =>
      Number(
        db.prepare("SELECT stock FROM products WHERE sku='COL-100'").get()!
          .stock,
      ),
  };
}
test("Industry · concorrência sobre o mesmo componente e cancelamento não deixam reserva parcial", (t) => {
  const { write, read, plan } = setup(t);
  const a = plan(20),
    b = plan(7, "B");
  const reserved = write("reserve", a);
  const before = read({ qty: "7" }).requirements;
  assert.equal(before.find((it) => it.material === "CELL")?.missing, 6);
  assert.throws(() => write("reserve", b), refusal(409));
  assert.throws(() => write("reserve", a), refusal(409));
  assert.deepEqual(read({ qty: "7" }).requirements, before);
  assert.equal(read().selected?.state, "planned");
  assert.equal(read().history.length, 1);
  write("cancel", reserved);
  write("reserve", b);
  assert.equal(
    read().requirements.find((it) => it.material === "CELL")?.available,
    34,
  );
});
test("Industry · parada bloqueia conclusão e centro até reparo, inspeção parcial e saldo único", (t) => {
  const { write, read, plan, stock, db } = setup(t);
  const before = stock();
  const a = write("start", write("reserve", plan()));
  const b = write("reserve", plan());
  const stopped = write("stop", { ...a, reason: "Sensor travado" });
  assert.throws(() => write("finish", stopped), refusal(409));
  assert.throws(() => write("start", b), refusal(409));
  assert.throws(
    () =>
      write("service", { center: "A", version: 1, note: "Troca preventiva" }),
    refusal(409),
  );
  assert.throws(() => write("cancel", stopped), refusal(409));
  const repaired = write("repair", { ...stopped, note: "Sensor realinhado" });
  const quality = write("finish", repaired);
  write("start", b);
  assert.throws(() => write("release", quality), refusal(409));
  assert.throws(
    () => write("inspect", { ...quality, approved: 5 }),
    refusal(400),
  );
  const checked = write("inspect", { ...quality, approved: 3 });
  assert.equal(stock(), before);
  const issued = write("release", checked);
  assert.throws(() => write("release", checked), refusal(409));
  assert.throws(() => write("release", issued), refusal(409));
  assert.equal(stock(), before + 3);
  const result = read({ q: "lt-00001" });
  assert.equal(result.total, 1);
  assert.equal(result.stats.stops, 1);
  assert.equal(result.stats.inspected, 4);
  assert.equal(result.stats.delivered, 3);
  assert.equal(result.history.length, 8);
  assert.equal(
    db
      .prepare("SELECT COUNT(*) n FROM wms_moves WHERE note LIKE 'LT-00001%'")
      .get()?.n,
    1,
  );
});
test("Industry · lote insuficiente, rastreamento FIFO, abertura repetida e preventiva", (t) => {
  const { read, write, plan, db } = setup(t);
  const a = plan(41, "A", "LEI-200");
  assert.throws(() => write("reserve", a), refusal(409));
  for (const material of ["CPU", "LENS"]) {
    const receipt = { material, lot: "EXT-" + material, qty: 10 };
    write("receive", receipt);
    assert.throws(() => write("receive", receipt), refusal(409));
  }
  const test = write("finish", write("start", write("reserve", a)));
  const rejected = write("inspect", { ...test, approved: 0 });
  assert.throws(() => write("release", rejected), refusal(409));
  const trace = read({ q: "ext-cpu" });
  assert.equal(trace.total, 1);
  assert.equal(trace.allocations.find((l) => l.lot === "EXT-CPU")?.qty, 9);
  assert.equal(trace.centers[0].due, true);
  industry.init(db);
  industry.seed(db);
  assert.equal(
    read().requirements.find((m) => m.material === "CPU")?.available,
    1,
  );
  const b = write("reserve", plan(1));
  assert.throws(() => write("start", b), refusal(409));
  const request = {
    center: "A",
    version: trace.centers[0].version,
    note: "Bancada revisada",
  };
  write("service", request);
  assert.throws(() => write("service", request), refusal(409));
  write("start", b);
  assert.equal(read().service[0].note, request.note);
});
test("Industry · autorização, campos inválidos e divergência do saldo físico", (t) => {
  const { plan, read, db, write } = setup(t);
  assert.throws(() => industry.write(db, viewer, "plan", {}), refusal(403));
  assert.throws(
    () => industry.read(db, { ...actor, role: "sales" }, "board", {}),
    refusal(403),
  );
  assert.throws(() => read({ id: "-1" }), refusal(400));
  assert.throws(() => plan(0), refusal(400));
  const checked = write("inspect", {
    ...write("finish", write("start", write("reserve", plan()))),
    approved: 4,
  });
  db.exec("UPDATE products SET stock=100000000 WHERE sku='COL-100'");
  assert.throws(() => write("release", checked), refusal(409));
  assert.equal(read().selected?.state, "approved");
  assert.equal(read().stats.delivered, 0);
});
