import { buildApp } from "../server/app.ts";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const app = await buildApp({ demo: true });
const url = await app.listen({ host: "127.0.0.1", port: 0 });
async function request(path, data) {
  const r = await fetch(
    url + "/api/" + path,
    data
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": randomUUID(),
          },
          body: JSON.stringify(data),
        }
      : {},
  );
  const body = await r.json();
  if (!r.ok) throw Error(path + " · " + body.message);
  return body;
}
const orderId = 1;
async function snapshot(label) {
  const { order, transport, tasks } = await request(
    "hub/overview?id=" + orderId,
  );
  const { items } = await request("wms/products?q=COL-100");
  const { stock, reserved } = items[0];
  const {
    orders: [doc],
  } = await request("sales/list?q=PV-00001");
  assert.equal(doc.status, order.status);
  console.log(
    label.padEnd(18),
    order.status.padEnd(11),
    "·",
    stock,
    "físicos ·",
    stock - reserved,
    "livres · versão",
    doc.version,
  );
  return { order, transport, tasks, stock, reserved };
}
try {
  console.log("PV-00001 · demonstração isolada em memória");
  const { order, stock } = await snapshot("Abertura");
  assert.equal(order.sku, "COL-100");
  const {
    items: [lab],
  } = await request("lab/list?company=01&branch=01&q=PV-00001");
  const { customerVersion, skuVersion } = lab;
  const receipt = await request("lab/simulate", {
    company: "01",
    branch: "01",
    id: orderId,
    version: 1,
    customerVersion,
    skuVersion,
  });
  console.log("Recibo local", receipt.receipt);
  let version = 1;
  async function change(label, route, params = {}) {
    const result = await request(route, { id: orderId, version, ...params });
    assert.equal(result.version, version + 1);
    version = result.version;
    return snapshot(label);
  }
  const r = await change("Reserva", "wms/reserve");
  assert.equal(r.stock, stock);
  assert.equal(r.reserved, 4);
  await change("Separação", "wms/pick");
  const payload = {
    xml: readFileSync("public/exemplo-nfe.xml", "utf8"),
    orderId,
  };
  const check = await request("fiscal/preview", payload);
  assert.equal(check.issues.length, 0);
  const note = await request("fiscal/import", payload);
  const audited = await request("fiscal/review", {
    id: note.id,
    version: note.version,
    action: "check",
  });
  assert.equal(audited.status, "checked");
  console.log(
    "Conferência interna · NF-e",
    note.number,
    "· R$",
    note.cents / 100,
  );
  const { transport, stock: finalStock } = await change(
    "Despacho",
    "tms/ship",
    { carrier: "Via Sul", tracking: "RTE-1208", days: 2 },
  );
  assert.equal(transport.tracking, "RTE-1208");
  assert.equal(finalStock, stock - 4);
  const { tasks } = await change("Ocorrência", "tms/event", {
    kind: "incident",
    note: "Desvio de rota informado pela transportadora.",
  });
  const task = tasks.find(
    (t) => t.area === "tms" && t.title.includes("PV-00001"),
  );
  assert.ok(task);
  console.log("Tarefa automática ·", task.title);
  const reply = await request("hub/ask", {
    text: "Qual é o rastreio do PV-00001?",
  });
  console.log(reply.facts[0]);
  assert.match(reply.facts[0], /RTE-1208/);
  await request("hub/finish", { id: task.id, version: task.version });
  const end = await change("Entrega", "tms/deliver", {
    proof: "Recebido pela portaria sem ressalvas",
  });
  assert.equal(end.order.status, "delivered");
  console.log("Concluído · banco de demonstração preservado");
} finally {
  await app.close();
}
