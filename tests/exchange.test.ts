import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { buildApp } from "../server/app.ts";
import { openStores } from "../server/tenants.ts";
import { atomic, change } from "../server/domain.ts";
import { get } from "../server/lab.ts";
import { read } from "../server/exchange.ts";
import { Problem, type Actor, type Area } from "../shared.ts";

const admin: Actor = { role: "admin", id: "gestao", name: "Gestão" };
const finance: Actor = { ...admin, id: "financeiro" };
const lab: Actor = { ...admin, role: "lab", id: "lab" };
const seller: Actor = { ...admin, role: "sales", id: "ana" };
const buyer: Actor = { ...admin, role: "sales", id: "bia" };
const office = { company: "01", branch: "01" };
const body = {
  ...office,
  supplier: "Fornecedor Sul",
  center: "PCP",
  cents: 500001,
};
function fixture(t: TestContext) {
  const stores = openStores(
    ":memory:",
    [admin, finance, seller, buyer, lab],
    "sandbox",
  );
  t.after(() => stores.close());
  const db = stores.primary;
  function call(
    a: Actor,
    route: string,
    data: unknown,
    area: Area = "exchange",
  ) {
    return atomic(db, () => change(db, a, area, route, data, true)) as {
      id: number;
      version: number;
      state?: string;
    };
  }
  const board = (a: Actor) => read(db, a, "board", {});
  return { db, call, board };
}
function blocked(f: () => unknown, status = 403) {
  assert.throws(f, (e: unknown) => e instanceof Problem && e.status === status);
}
test("EAI · filtra a fila antes da paginação, respeita o perfil e preserva o recibo", (t) => {
  const { db, call, board } = fixture(t);
  const query = (queue: string) => read(db, lab, "board", { queue });
  for (let i = 0; i < 19; i++) {
    const purchase = call(seller, "request", { ...body, cents: 1200 });
    call(admin, "approve", purchase);
    const { id, version } = board(lab).queue[0];
    if (i !== 2)
      call(lab, "deliver", {
        id, version, mode: i === 0 ? "lost" : i === 1 ? "offline" : "normal",
      });
  }
  assert.equal(board(lab).more[1], true);
  assert.deepEqual(query("pending").queue.map((q) => q.state), ["queued", "offline", "unknown"]);
  const recovery = query("recovery");
  assert.equal(recovery.more[1], false);
  assert.deepEqual(recovery.queue.map((q) => q.state), ["offline", "unknown"]);
  assert.equal(read(db, seller, "board", { queue: "recovery" }).queue.length, 0);
  assert.throws(() => query("invalid"));
  const { id, version, receipt } = recovery.queue[1];
  assert.ok(receipt);
  call(lab, "deliver", { id, version, mode: "normal" });
  assert.equal(query("recovery").queue.length, 1);
  const last = read(db, lab, "board", { page: "1" }).queue.find((q) => q.id === id);
  assert.equal(last?.receipt, receipt);
});
test("Flow · valor de corte, segregação, versão e emissão atômica", (t) => {
  const { call, board } = fixture(t);
  const a = call(seller, "request", body);
  blocked(() => call(seller, "approve", a));
  const next = call(admin, "approve", a);
  assert.equal(next.state, "finance");
  assert.equal(board(admin).queue.length, 0);
  blocked(() => call(admin, "approve", a), 409);
  const b = { id: a.id, version: 2 };
  blocked(() => call(admin, "approve", b));
  assert.equal(call(finance, "approve", b).state, "approved");
  blocked(() => call(finance, "approve", b), 409);
  assert.equal(board(admin).queue.length, 1);
  assert.equal(board(lab).requests.length, 0);
  assert.equal(board(lab).events.length, 0);
  assert.equal(board(buyer).requests.length, 0);
  assert.equal(board(seller).queue.length, 0);
  const edge = call(admin, "request", { ...body, cents: 500000 });
  blocked(() => call(admin, "approve", edge));
  assert.equal(call(finance, "approve", edge).state, "approved");
  const last = call(seller, "request", body);
  blocked(() => call(admin, "reject", last), 400);
  assert.equal(
    call(admin, "reject", { ...last, reason: "Centro incorreto" }).state,
    "rejected",
  );
  assert.equal(board(admin).queue.length, 2);
});
test("EAI · recibo atual, mesmo efeito para reenvio e bloqueio de cancelamento", (t) => {
  const { call, board, db } = fixture(t);
  const args = { ...office, id: 1 };
  const row = get(db, args);
  const ref = {
    ...args,
    version: row.version,
    customerVersion: row.customerVersion,
    skuVersion: row.skuVersion,
  };
  call(lab, "simulate", ref, "lab");
  const { id } = board(lab).receipts[0];
  call(
    lab,
    "map",
    { ...ref, client: row.client, store: row.store, product: "ERR-100" },
    "lab",
  );
  blocked(() => call(lab, "submit", { id }), 409);
  const updated = get(db, args);
  call(
    lab,
    "map",
    {
      ...ref,
      skuVersion: updated.skuVersion,
      client: row.client,
      store: row.store,
      product: row.product,
    },
    "lab",
  );
  const queued = call(lab, "submit", { id });
  assert.equal(call(lab, "submit", { id }).id, queued.id);
  assert.equal(board(lab).queue.length, 1);
  assert.equal(board(lab).queue[0].packet.cents, 150000);
  blocked(() => call(seller, "cancel", { id: 1, version: 1 }, "sales"), 409);
  blocked(() =>
    call(seller, "deliver", { id: queued.id, version: 1, mode: "normal" }),
  );
  call(lab, "deliver", { id: queued.id, version: 1, mode: "lost" });
  const first = board(admin).queue[0];
  assert.equal(first.state, "unknown");
  call(admin, "deliver", { id: first.id, version: 2, mode: "normal" });
  const restored = board(admin).queue[0];
  assert.ok(first.receipt && restored.receipt === first.receipt);
  assert.equal(restored.attempts, 2);
});
test("EAI · o pedido do percurso não admite envio manual", (t) => {
  const { call, db, board } = fixture(t);
  let run = call(admin, "start", { variant: "standard" }, "scenario");
  for (let n = 0; n < 3; n++)
    run = call(
      admin,
      "advance",
      { id: run.id, version: run.version },
      "scenario",
    );
  const receipt = db
    .prepare("SELECT id FROM lab_receipts ORDER BY id DESC LIMIT 1")
    .get();
  assert.ok(receipt);
  assert.equal(board(admin).receipts.length, 0);
  blocked(() => call(admin, "submit", { id: receipt.id }), 409);
});
test("Control Center · perfil, empresa, restrição de ensaios e remoção de informações de sessão", async (t) => {
  const users = [admin, lab, { ...admin, id: "outro", tenant: "norte" }].map(
    (a) => ({ ...a, token: randomUUID() }),
  );
  const app = await buildApp({ users });
  t.after(() => app.close());
  const req = (i: number, path = "ops/control") =>
    app.inject({
      url: "/api/" + path,
      headers: { authorization: "Bearer " + users[i].token },
    });
  assert.equal((await req(1)).statusCode, 403);
  assert.equal((await req(0, "cases/run?key=access")).statusCode, 403);
  const a = await req(0);
  assert.equal(a.statusCode, 200);
  assert.equal(a.json().failedAuth, 2);
  assert.equal(a.json().runtime.sessions.count, 0);
  assert.equal((await req(2)).json().failedAuth, 0);
  assert.ok(!users.some((u) => a.body.includes(u.token)));
});

test("Flow · papéis especializados respeitam as duas alçadas e não operam a integração", (t) => {
  const { call, board } = fixture(t);
  const m: Actor = { ...admin, id: "gerente", role: "manager" };
  const f: Actor = { ...finance, role: "finance" };
  const req = call(seller, "request", body);
  blocked(() => call(f, "approve", req));
  blocked(() => call(m, "request", body));
  call(m, "approve", req);
  const ref = { id: req.id, version: 2 };
  blocked(() => call(m, "reject", { ...ref, reason: "Sem saldo" }));
  call(f, "approve", ref);
  assert.equal(board(admin).queue.length, 1);
  assert.equal(board(f).queue.length, 0);
  assert.equal(board(m).receipts.length, 0);
  blocked(() => call(f, "deliver", { id: 1, version: 1, mode: "normal" }));
});
