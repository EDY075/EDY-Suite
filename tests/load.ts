import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { buildApp } from "../server/app.ts";

const app = await buildApp({ demo: true });
const parallel = 12,
  rounds = 12;
const samples: number[] = [];
try {
  const url = await app.listen({ port: 0, host: "127.0.0.1" });
  async function request(path: string, body?: object, measure = true) {
    const headers = body
      ? { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }
      : undefined;
    const start = performance.now();
    const r = await fetch(url + "/api/" + path, {
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
      headers,
      signal: AbortSignal.timeout(10000),
    });
    const json = await r.json();
    if (measure) samples.push(performance.now() - start);
    assert.equal(r.status, 200, JSON.stringify(json).slice(0, 140));
    return json;
  }
  async function processOrder(label: string, measure = true) {
    const write = (path: string, body: object) => request(path, body, measure);
    const { id } = await write("sales/create", {
      customer: "Carga " + label,
      city: "Santos",
      qty: 1,
      productId: 8,
    });
    await write("wms/reserve", { id, version: 1 });
    await write("wms/pick", { id, version: 2 });
    await write("tms/ship", {
      id,
      version: 3,
      carrier: "Via Sul",
      tracking: "EXP-" + label,
      days: 1,
    });
    await write("tms/deliver", {
      id,
      version: 4,
      proof: "Recebido no depósito",
    });
    const data = await request("hub/overview?id=" + id, undefined, measure);
    assert.equal(data.order.id, id);
    assert.equal(data.order.status, "delivered");
    assert.equal(data.transport.tracking, "EXP-" + label);
  }
  await Promise.all(
    Array.from({ length: parallel }, (_, i) =>
      processOrder("WARM-" + i, false),
    ),
  );
  const totals = async () =>
    (await request("bi/summary?days=30", undefined, false)).totals;
  const before = await totals();
  const start = performance.now();
  await Promise.all(
    Array.from({ length: parallel }, async (_, i) => {
      for (let n = 0; n < rounds; n++) await processOrder(i + "-" + n);
    }),
  );
  const seconds = (performance.now() - start) / 1000;
  const after = await totals();
  const count = parallel * rounds;
  assert.equal(after.delivered, before.delivered + count);
  assert.equal(after.stock, before.stock - count);
  assert.equal(after.reserved, before.reserved);
  assert.equal(samples.length, count * 6);
  samples.sort((a, b) => a - b);
  const percentile = (p: number) =>
    Number(samples[Math.ceil(samples.length * p) - 1].toFixed(2));
  console.log(
    JSON.stringify({
      node: process.version,
      host: "loopback",
      sqlite: "memory",
      parallel,
      orders: count,
      requests: samples.length,
      seconds: Number(seconds.toFixed(3)),
      requestsPerSecond: Math.round(samples.length / seconds),
      p50ms: percentile(0.5),
      p95ms: percentile(0.95),
      p99ms: percentile(0.99),
    }),
  );
} finally {
  await app.close();
}
