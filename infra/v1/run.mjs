import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { api, request, until, token, createClient } from "./client.mjs";
import { prepare, secret, compose } from "./prepare.mjs";
import { saleFromLab } from "./service/contract.mjs";

const action = process.argv[2];
const filename = process.argv[3] ? resolve(process.argv[3]) : null;
process.chdir(import.meta.dirname);

const grafana = "http://127.0.0.1:3463/api/";
let call, receipt, send;
async function query(path) {
  const auth =
    "Basic " + Buffer.from("admin:" + secret("grafana")).toString("base64");
  const res = await request(grafana + path, {
    headers: { authorization: auth },
  });
  if (!res.ok) throw new Error("Grafana indisponível.");
  return res.json();
}
async function verify() {
  const { rehearsal } = await import("../../scripts/contracts.ts");
  const { sale, purchase } = rehearsal();
  const first = saleFromLab(sale.payload);
  const second = {
    version: 1,
    company: "01",
    branch: "01",
    key: purchase.key,
    kind: "purchase",
    cents: purchase.payload.valorCentavos,
  };
  assert.equal((await request(api + "/summary")).status, 401);
  await call("/events", { message: "X".repeat(2049) }, 413);
  assert.equal(
    (
      await request(api + "/events", {
        method: "POST",
        headers: { authorization: "Bearer invalid" },
      })
    ).status,
    401,
  );
  const check = await send(first);
  const replay = await call("/events", first);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.id, check.id);
  const hit = await receipt(first);
  assert.equal(hit.source, "redis");
  await call("/events", { ...first, cents: first.cents + 1 }, 409);
  await call("/events", { ...first, user: "unexpected" }, 400);
  const purchaseReceipt = await send(second);
  const sample = { ...first, key: "qa-" + randomUUID() };
  const entries = await Promise.all(
    Array.from({ length: 12 }, () => call("/events", sample)),
  );
  assert.equal(new Set(entries.map((r) => r.id)).size, 1);
  assert.equal(entries.filter((r) => !r.duplicate).length, 1);
  await receipt({ ...sample, branch: "02" }, 404);
  const result = await send(sample);
  const branch = await send({ ...sample, branch: "02" });
  assert.notEqual(result.id, branch.id);
  const dash = await query("dashboards/uid/edy-events");
  assert.equal(dash.dashboard.panels.length, 6);
  for (const panel of dash.dashboard.panels)
    await until(async function metricas() {
      await call("/summary");
      const { data } = await query(
        "datasources/proxy/uid/edy/api/v1/query?query=" +
          encodeURIComponent(panel.targets[0].expr),
      );
      return data.result.some((row) => Number.isFinite(Number(row.value[1])));
    });
  console.log(
    JSON.stringify(
      {
        sale: check.id,
        purchase: purchaseReceipt.id,
        cache: hit.source,
        replays: 11,
        panels: 6,
        summary: await call("/summary"),
      },
      null,
      2,
    ),
  );
}
async function failure() {
  const sample = {
    version: 1,
    company: "01",
    branch: "01",
    kind: "sale",
    key: "offline-" + randomUUID(),
    cents: 150000,
  };
  let result;
  try {
    compose(["stop", "broker"]);
    await until(async function brokerParado() {
      return !(await call("/summary")).broker;
    });
    result = await call("/events", sample);
    assert.equal((await receipt(sample)).status, "pending");
    assert.equal((await call("/events", sample)).id, result.id);
  } finally {
    compose(["start", "broker"]);
  }
  const r = await until(async function recuperacao() {
    const d = await receipt(sample);
    if (d.status === "confirmed") return d;
  }, 90000);
  assert.equal(r.id, result.id);
  assert.equal(r.cents, sample.cents);
  console.log(
    JSON.stringify({
      offline: "pending",
      after: r.status,
      receipt: r.id,
      attempts: r.attempts,
    }),
  );
}

switch (action) {
  case "provision":
    prepare();
    break;
  case "up":
    prepare();
    compose(["up", "-d", "--build"]);
    await until(async function prontidao() {
      return (
        (await request(api + "/health")).ok &&
        !!(await token()) &&
        !!(await query("health"))
      );
    }, 150000);
    console.log(
      "Serviço pronto. Abra http://127.0.0.1:3463/d/edy-events para consultar os indicadores.",
    );
    break;
  case "restore":
    compose([
      "exec",
      "-T",
      "db",
      "sh",
      "-ec",
      readFileSync("restore.sh", "utf8").replaceAll("\r\n", "\n"),
    ]);
    break;
  case "stop":
    compose(["stop"]);
    break;
  case "load":
    ({ call, receipt, send } = createClient(await token()));
    const before = await call("/summary");
    assert.equal(
      before.pending,
      0,
      "Aguarde a reconciliação antes do teste isolado.",
    );
    compose(["run", "--rm", "-T", "--no-deps", "load"]);
    const after = await until(async function fila() {
      const r = await call("/summary");
      if (!r.pending) return r;
    });
    assert.equal(after.accepted - before.accepted, 100);
    assert.equal(after.confirmed - before.confirmed, 100);
    console.log(
      "100 eventos distintos, 100 confirmações e fila sem pendências.",
    );
    break;
  case "status":
    ({ call, receipt, send } = createClient(await token()));
    console.log(await call("/summary"));
    break;
  case "verify":
    ({ call, receipt, send } = createClient(await token()));
    await verify();
    break;
  case "failure":
    ({ call, receipt, send } = createClient(await token()));
    await failure();
    break;
  case "send":
    if (!filename) throw new Error("Informe o caminho do JSON do EAI.");
    ({ call, receipt, send } = createClient(await token()));
    console.log(
      await send(
        JSON.parse(readFileSync(filename, "utf8").replace(/^\uFEFF/, "")),
      ),
    );
    break;
  default:
    throw new Error(
      "Use up, verify, status, send arquivo.json, failure, load, restore, provision ou stop.",
    );
}
