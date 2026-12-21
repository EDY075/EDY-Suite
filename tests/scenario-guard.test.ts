import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { buildApp } from "../server/app.ts";
import { orderNo } from "../shared.ts";
import type { Run } from "../scenario.ts";

test("O percurso fiscal impede despacho manual, segunda nota e envio paralelo. O assistente acompanha o mesmo pedido e chamado.", async (t) => {
  const app = await buildApp({ demo: true });
  t.after(() => app.close());
  async function post(path: string, body: object, expected = 200) {
    const r = await app.inject({
      url: "/api/" + path,
      method: "POST",
      headers: { "idempotency-key": randomUUID() },
      payload: body,
    });
    assert.equal(r.statusCode, expected, path + " " + r.body.slice(0, 150));
    return r.json();
  }
  const ask = async (text: string) =>
    (await post("hub/ask", { text })).facts as string[];
  const totals = async () =>
    (await app.inject("/api/bi/summary?days=1")).json().journeys;
  let run: Run = await post("scenario/start", { variant: "retry" });
  const advance = async () => {
    run = await post("scenario/advance", { id: run.id, version: run.version });
  };
  await advance();
  const ref = orderNo(run.orderId!);
  const order = { id: run.orderId, version: 1 };
  for (const path of ["sales/send", "sales/cancel", "wms/reserve"])
    await post(path, order, 409);
  assert.match(
    (await ask("Recebível do " + ref)).join(" "),
    /Aguardando autorização/,
  );
  assert.deepEqual(await ask("Recebível do pedido 9999"), []);
  assert.deepEqual(await ask("Como está o percurso do cliente Pátio Sul?"), []);
  assert.deepEqual(await ask("Como está o chamado HD-99999?"), []);
  assert.equal((await totals()).dueCents, 0);
  for (let i = 0; i < 6; i++) await advance();
  assert.equal(run.next, "fiscal");
  assert.equal(run.events.at(-1)?.failed, true);
  const xml = readFileSync("public/exemplo-nfe.xml", "utf8");
  await post("fiscal/import", { orderId: run.orderId, xml }, 409);
  await post(
    "tms/ship",
    { ...order, version: 3, carrier: "Via Sul", tracking: "RTE-9284", days: 2 },
    409,
  );
  assert.equal((await totals()).dueCents, 0);
  await advance();
  assert.equal(run.next, "ship");
  assert.equal((await totals()).dueCents, 150000);
  await advance();
  await advance();
  await advance();
  assert.equal(run.next, "deliver");
  assert.match(
    (await ask("Como está o chamado " + run.ticket + "?")).join(" "),
    /em acompanhamento/,
  );
  const pending = await totals();
  assert.equal(pending.openTickets, 1);
  assert.equal(pending.paidCents, 0);
  await advance();
  await advance();
  assert.deepEqual(await totals(), {
    orders: 1,
    tickets: 1,
    openTickets: 0,
    settled: 1,
    dueCents: 0,
    paidCents: 150000,
  });
  assert.match(
    (await ask("Como está o chamado " + run.ticket + "?")).join(" "),
    /encerrado/,
  );
  assert.match(
    (await ask("Como está o último percurso?")).join(" "),
    /Pagamento recebido/,
  );
  await post("sales/send", { ...order, version: 6 }, 409);
  assert.equal((await app.inject("/api/ops/overview")).json().outbox.length, 0);
});

test("A simulação e os seus chamados exigem o perfil de administração", async (t) => {
  const users = (
    ["viewer", "sales", "tms", "fiscal", "wms", "lab"] as const
  ).map((role) => ({ id: role, name: role, role, token: randomUUID() }));
  const app = await buildApp({ fixtures: true, users });
  t.after(() => app.close());
  for (const user of users) {
    const headers = { authorization: "Bearer " + user.token };
    for (const text of [
      "Como está o chamado HD-00001?",
      "Como está o percurso 1?",
    ]) {
      assert.equal(
        (
          await app.inject({
            url: "/api/hub/ask",
            method: "POST",
            payload: { text },
            headers,
          })
        ).statusCode,
        403,
      );
    }
    assert.equal(
      (await app.inject({ url: "/api/scenario/overview", headers })).statusCode,
      403,
    );
  }
});
