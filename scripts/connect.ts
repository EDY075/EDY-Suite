import { strict as assert } from "node:assert";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { buildApp } from "../server/app.ts";

const moduleUrl = new URL("../../EDY-Connect/server/app.ts", import.meta.url);
const connectModule = await import(moduleUrl.href);
const connect = await connectModule.buildApp({
  db: ":memory:",
  demo: true,
  env: {},
});
try {
  const url = await connect.listen({ port: 0, host: "127.0.0.1" });
  const connectPort = Number(new URL(url).port);
  assert.ok(connectPort > 0);
  const app = await buildApp({ demo: true, connectPort });
  try {
    const get = async (path: string) => {
      const response = await fetch(url + "/api/" + path, {
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const before = (await get("jobs?flowId=vendas")).total;
    const key = randomUUID();
    const send = async (token: string) => {
      const response = await app.inject({
        url: "/api/sales/send",
        method: "POST",
        headers: { "idempotency-key": token },
        payload: { id: 1, version: 1 },
      });
      assert.equal(response.statusCode, 200, response.body);
      return response.json<{ id: number; job: string }>();
    };
    const [initial, concurrent] = await Promise.all([send(key), send(key)]);
    assert.equal(initial.id, 1);
    assert.match(initial.job, /^ex-/);
    assert.deepEqual(initial, concurrent);
    assert.deepEqual(await send(randomUUID()), initial);
    assert.equal((await get("jobs?flowId=vendas")).total, before + 1);
    const path = "jobs/" + encodeURIComponent(initial.job);
    let job = await get(path);
    for (let n = 0; n < 50 && job.status !== "success"; n++) {
      await sleep(100);
      job = await get(path);
    }
    assert.equal(job.flowId, "vendas");
    assert.equal(job.status, "success");
    assert.deepEqual(JSON.parse(job.raw), {
      pedido: "PV-00001",
      cliente: "Horizonte Distribuição",
      valor: 1500,
    });
    assert.deepEqual(JSON.parse(job.body), {
      order: "PV-00001",
      customer: "Horizonte Distribuição",
      cents: 150000,
    });
    const cancel = await app.inject({
      url: "/api/sales/cancel",
      method: "POST",
      headers: { "idempotency-key": randomUUID() },
      payload: { id: 1, version: 1 },
    });
    assert.equal(cancel.statusCode, 409);
    console.log(
      "Connect local · PV-00001 · três envios da Suite · uma execução · 150000 centavos · ERP simulado",
    );
  } finally {
    await app.close();
  }
} finally {
  await connect.close();
}
