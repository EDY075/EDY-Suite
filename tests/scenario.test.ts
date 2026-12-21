import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { buildApp } from "../server/app.ts";
import { openStores, atomic } from "../server/tenants.ts";
import * as scenario from "../server/scenario.ts";
import * as sales from "../server/sales.ts";
import * as wms from "../server/wms.ts";
import { Problem, type Actor } from "../shared.ts";
import { steps, type Run, type Step, type Variant } from "../scenario.ts";

const admin: Actor = { id: "atendimento", name: "Equipe Sul", role: "admin" };
const conflict = (e: unknown) => e instanceof Problem && e.status === 409;
const forbidden = (e: unknown) => e instanceof Problem && e.status === 403;

function fixture(t: TestContext) {
  const stores = openStores(":memory:", [admin], "sandbox");
  t.after(() => stores.close());
  scenario.seed(stores.primary);
  const db = stores.primary;
  const write = (action: string, command: unknown) =>
    atomic(db, () => scenario.write(db, admin, action, command));
  const start = (variant: Variant) => write("start", { variant });
  const advance = (current: Run) =>
    write("advance", { id: current.id, version: current.version });
  const until = (current: Run, next: Step | null) => {
    for (let i = 0; i <= steps.length; i++) {
      if (current.next === next) return current;
      current = advance(current);
    }
    throw Error("Etapa não alcançada.");
  };
  const overview = (id?: number) =>
    scenario.read(db, admin, "overview", id ? { id: String(id) } : {});
  return { db, start, advance, until, overview };
}

test("Ecossistema · pedido, recibo, estoque, atendimento e pagamento têm o mesmo vínculo", (t) => {
  const { db, start, advance, until, overview } = fixture(t);
  assert.deepEqual(overview(), { run: null, history: [] });
  const crm = start("standard");
  assert.equal(crm.orderId, null);
  assert.equal(crm.totalCents, 150000);
  const reserved = until(crm, "pick");
  assert.equal(reserved.stock, 92);
  assert.equal(reserved.reserved, 4);
  assert.equal(reserved.available, 88);
  const orderId = reserved.orderId!;
  const invoice = until(reserved, "ship");
  assert.equal(invoice.receivedCents, 0);
  assert.equal(invoice.reserved, 4);
  assert.equal(
    db
      .prepare(
        "SELECT number FROM fiscal_notes WHERE orderId=? AND status='checked'",
      )
      .get(orderId)?.number,
    invoice.invoice,
  );
  assert.equal(
    db
      .prepare("SELECT COUNT(*) c FROM lab_receipts WHERE orderId=?")
      .get(orderId)?.c,
    1,
  );
  assert.equal(db.prepare("SELECT COUNT(*) c FROM sales_outbox").get()?.c, 0);
  const service = until(invoice, "deliver");
  assert.equal(service.stock, 88);
  assert.equal(service.reserved, 0);
  assert.equal(service.available, 88);
  assert.ok(service.tracking && service.ticket);
  const task = Number(service.events.at(-1)?.payload?.taskId);
  assert.equal(
    db.prepare("SELECT done FROM tasks WHERE id=?").get(task)?.done,
    null,
  );
  const delivery = advance(service);
  assert.ok(db.prepare("SELECT done FROM tasks WHERE id=?").get(task)?.done);
  assert.ok(
    db.prepare("SELECT proof FROM tms_shipments WHERE orderId=?").get(orderId)
      ?.proof,
  );
  assert.equal(delivery.receivedCents, 0);
  const paid = advance(delivery);
  assert.equal(paid.receivedCents, paid.totalCents);
  assert.equal(paid.next, null);
  assert.deepEqual(
    paid.events.map((e) => e.step),
    steps,
  );
  assert.ok(
    paid.events.every(
      (e) => e.payload?.simulation === true && e.payload?.runId === paid.id,
    ),
  );
  assert.ok(paid.events.slice(1).every((e) => e.payload?.orderId === orderId));
  assert.throws(() => advance(paid), conflict);
  assert.throws(() => advance(delivery), conflict);
  assert.deepEqual(overview().run, paid);
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) c FROM scenario_receivables WHERE receivedAt IS NOT NULL",
      )
      .get()?.c,
    1,
  );
  assert.deepEqual(db.prepare("pragma foreign_key_check").all(), []);
});

test("Ecossistema · divergência não grava nota, conta ou despacho até a correção", (t) => {
  const { db, start, advance, until, overview } = fixture(t);
  const first = until(start("retry"), "fiscal");
  const rejected = advance(first);
  assert.equal(rejected.next, "fiscal");
  assert.equal(rejected.events.at(-1)?.failed, true);
  assert.equal(rejected.invoice, null);
  assert.equal(rejected.receivedCents, 0);
  assert.equal(rejected.stock, 92);
  assert.equal(rejected.reserved, 4);
  assert.equal(rejected.tracking, null);
  assert.equal(
    db
      .prepare("SELECT id FROM fiscal_notes WHERE orderId=?")
      .get(first.orderId),
    undefined,
  );
  assert.equal(
    db
      .prepare("SELECT cents FROM scenario_receivables WHERE orderId=?")
      .get(first.orderId),
    undefined,
  );
  assert.throws(() => advance(first), conflict);
  const fixed = advance(rejected);
  assert.equal(fixed.next, "ship");
  assert.equal(fixed.events.at(-1)?.payload?.attempt, 2);
  assert.equal(fixed.events.at(-1)?.ref, rejected.events.at(-1)?.ref);
  assert.equal(until(fixed, null).receivedCents, 150000);
  assert.equal(overview().run?.events.filter((e) => e.failed).length, 1);
  assert.equal(
    db
      .prepare("SELECT COUNT(*) c FROM fiscal_notes WHERE orderId=?")
      .get(first.orderId)?.c,
    1,
  );
});

test("Ecossistema · atraso reutiliza a tarefa automática e encerra somente o chamado dessa venda", (t) => {
  const { db, start, advance, until, overview } = fixture(t);
  const before = Number(
    db.prepare("SELECT COUNT(*) c FROM tasks WHERE done IS NULL").get()?.c,
  );
  const incident = until(start("delay"), "helpdesk");
  const task = Number(incident.events.at(-1)?.payload?.taskId);
  const opened = advance(incident);
  assert.ok(task && task === opened.events.at(-1)?.payload?.taskId);
  assert.match(
    String(db.prepare("SELECT source FROM tasks WHERE id=?").get(task)?.source),
    /^Rastreio #/,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) c FROM tasks WHERE done IS NULL").get()?.c,
    before + 1,
  );
  const other = until(start("standard"), "deliver");
  assert.notEqual(other.ticket, opened.ticket);
  assert.notEqual(other.invoice, opened.invoice);
  assert.notEqual(other.tracking, opened.tracking);
  until(opened, null);
  assert.equal(
    db.prepare("SELECT COUNT(*) c FROM tasks WHERE done IS NULL").get()?.c,
    before + 1,
  );
  assert.equal(overview().run?.id, other.id);
  assert.equal(overview(opened.id).run?.next, null);
  assert.equal(overview().history.length, 2);
});

test("Ecossistema · alteração manual ou saldo insuficiente preservam as etapas já registradas", (t) => {
  const { db, start, until, advance, overview } = fixture(t);
  const cancelled = advance(start("standard"));
  atomic(db, () =>
    sales.write(db, admin, "cancel", { id: cancelled.orderId, version: 1 }),
  );
  assert.throws(() => advance(cancelled), conflict);
  const approved = until(start("standard"), "reserve");
  db.exec("UPDATE products SET stock=3 WHERE sku='COL-100'");
  assert.throws(() => advance(approved), conflict);
  assert.equal(overview().run?.next, "reserve");
  assert.equal(overview().run?.reserved, 0);
  db.exec("UPDATE products SET stock=92 WHERE sku='COL-100'");
  atomic(db, () =>
    wms.write(db, admin, "reserve", { id: approved.orderId, version: 1 }),
  );
  assert.throws(() => advance(approved), conflict);
  assert.equal(overview().run?.reserved, 4);
  assert.equal(overview().run?.version, approved.version);
});

test("Ecossistema · operação fechada em ambiente privado e sem perfil de administração", async (t) => {
  const { db } = fixture(t);
  for (const role of [
    "viewer",
    "sales",
    "lab",
    "wms",
    "fiscal",
    "tms",
  ] as const) {
    const actor = { ...admin, role };
    assert.throws(() => scenario.read(db, actor, "overview", {}), forbidden);
    assert.throws(
      () => scenario.write(db, actor, "start", { variant: "standard" }),
      forbidden,
    );
  }
  const token = randomUUID();
  const app = await buildApp({ users: [{ ...admin, token }] });
  t.after(() => app.close());
  const headers = {
    authorization: "Bearer " + token,
    "idempotency-key": randomUUID(),
  };
  assert.equal(
    (await app.inject({ url: "/api/scenario/overview", headers })).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/scenario/start",
        headers,
        payload: { variant: "standard" },
      })
    ).statusCode,
    403,
  );
});

test("Ecossistema · comandos repetidos via HTTP produzem um pedido e um só avanço", async (t) => {
  const app = await buildApp({ demo: true });
  t.after(() => app.close());
  const post = (route: string, payload: object, key: string = randomUUID()) =>
    app.inject({
      method: "POST",
      url: "/api/scenario/" + route,
      headers: { "idempotency-key": key },
      payload,
    });
  assert.equal((await post("start", { variant: "outro" })).statusCode, 400);
  const key = randomUUID();
  const first = await post("start", { variant: "standard" }, key);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(
    first.json(),
    (await post("start", { variant: "standard" }, key)).json(),
  );
  assert.equal(
    (await post("start", { variant: "delay" }, key)).statusCode,
    409,
  );
  const { id, version } = first.json();
  assert.equal(
    (await post("advance", { id, version, step: "cash" })).statusCode,
    400,
  );
  const command = randomUUID();
  const [a, b] = await Promise.all([
    post("advance", { id, version }, command),
    post("advance", { id, version }, command),
  ]);
  assert.equal(a.statusCode, 200);
  assert.deepEqual(a.json(), b.json());
  assert.equal(a.json().version, version + 1);
  assert.equal((await post("advance", { id, version })).statusCode, 409);
  assert.equal(
    (await app.inject("/api/scenario/overview")).json().run.orderId,
    a.json().orderId,
  );
  assert.equal(
    (await app.inject("/api/scenario/overview?id=999")).statusCode,
    404,
  );
  assert.equal((await app.inject("/api/sales/list")).json().total, 13);
});

test("Ecossistema · encerramento congela o saldo no momento da baixa financeira", (t) => {
  const { start, until, overview } = fixture(t);
  const closed = until(start("standard"), null);
  const event = closed.events.at(-1)!;
  assert.deepEqual(event.payload?.snapshot, {
    at: event.at,
    stock: 88,
    reserved: 0,
    available: 88,
  });
  const active = start("retry");
  const next = until(start("delay"), "pick");
  assert.equal(next.reserved, 4);
  assert.equal(overview(active.id).run?.available, 84);
  assert.deepEqual(overview(closed.id).run, closed);
  until(next, null);
  assert.equal(overview(active.id).run?.stock, 84);
  assert.deepEqual(overview(closed.id).run, closed);
});

test("Ecossistema · esgotamento exige entrada pelo Warehouse para continuar", (t) => {
  const { db, start, until, advance, overview } = fixture(t);
  db.exec("UPDATE products SET stock=4 WHERE sku='COL-100'");
  const waiting = until(start("standard"), "reserve");
  const pending = start("delay");
  const closed = until(start("retry"), null);
  const before = overview().history.length;
  assert.equal(closed.available, 0);
  assert.throws(() => start("standard"), /Warehouse/);
  assert.throws(() => advance(waiting), /Warehouse/);
  assert.throws(() => advance(pending), /Warehouse/);
  assert.equal(overview().history.length, before);
  assert.equal(overview(waiting.id).run?.available, 0);
  const product = db
    .prepare("SELECT id,version FROM products WHERE sku='COL-100'")
    .get()!;
  atomic(db, () =>
    wms.write(db, admin, "receive", {
      ...product,
      qty: 4,
      note: "Entrada de mercadoria",
    }),
  );
  const resumed = advance(waiting);
  assert.equal(resumed.next, "pick");
  assert.equal(resumed.reserved, 4);
  assert.equal(resumed.stock, 4);
  assert.equal(overview(closed.id).run?.stock, 0);
});
