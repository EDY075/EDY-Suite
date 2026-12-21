import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createRemoteJWKSet, jwtVerify } from "jose";
import pg from "pg";
import { createClient } from "redis";
import amqp from "amqplib";
import { event, scope } from "./contract.mjs";
import { tracer, record, duration, pending, flush } from "./telemetry.mjs";

const secret = (name) => readFileSync("/run/secrets/" + name, "utf8").trim();
const pgPool = new pg.Pool({
  host: "db",
  database: "edy",
  user: "edy",
  password: secret("database"),
  connectionTimeoutMillis: 3000,
  statement_timeout: 3000,
});
pgPool.on("error", () => console.error("Conexão PostgreSQL indisponível."));
const cache = createClient({
  url: "redis://cache:6379",
  password: secret("cache"),
  disableOfflineQueue: true,
});
cache.on("error", () => console.error("Cache indisponível."));
void cache.connect().catch(() => {});
const jwks = createRemoteJWKSet(
  new URL("http://identity:8080/realms/edy/protocol/openid-connect/certs"),
);
async function authorized(req) {
  const bearer = /^Bearer ([^ ]+)$/i.exec(req.headers.authorization ?? "");
  if (!bearer) return false;
  try {
    const { payload } = await jwtVerify(bearer[1], jwks, {
      issuer: "http://127.0.0.1:3462/realms/edy",
      audience: "edy-bridge",
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "sub"],
    });
    return payload.azp === "suite" && payload.typ === "Bearer";
  } catch {
    return false;
  }
}

// O PostgreSQL retém a intenção até o consumidor confirmar a conciliação.
const queue = "edy.reconciliation.v1";
let online = false;
const cachePrefix = crypto.randomUUID();
async function dispatch(channel) {
  const rows =
    await pgPool.query(`UPDATE events SET retry_at=now()+interval '5 seconds',attempts=attempts+1
    WHERE id IN (SELECT id FROM events WHERE confirmed_at IS NULL AND retry_at<=now()
      ORDER BY retry_at,id LIMIT 64 FOR UPDATE SKIP LOCKED) RETURNING id`);
  for (const row of rows.rows)
    channel.sendToQueue(queue, Buffer.from(row.id), {
      persistent: true,
      messageId: row.id,
    });
  if (rows.rowCount) await channel.waitForConfirms();
}
async function consume(channel, msg) {
  if (!msg) return;
  const span = tracer.startSpan("receipt.confirm");
  try {
    const id = msg.content.toString();
    if (!/^[1-9][0-9]{0,17}$/.test(id)) {
      channel.nack(msg, false, false);
      return;
    }
    const result = await pgPool.query(
      "UPDATE events SET confirmed_at=clock_timestamp() WHERE id=$1 AND confirmed_at IS NULL",
      [id],
    );
    if (result.rowCount) record("confirmed");
    channel.ack(msg);
  } catch {
    span.setStatus({ code: 2 });
    // Uma entrega sem recibo continua elegível na fila transacional.
    try {
      channel.nack(msg, false, false);
    } catch {}
  } finally {
    span.end();
  }
}
async function worker() {
  for (;;) {
    let conn;
    try {
      conn = await amqp.connect(
        {
          hostname: "broker",
          username: "edy",
          password: secret("broker"),
          heartbeat: 6,
        },
        { timeout: 4000 },
      );
      let disconnected = false;
      const offline = () => {
        disconnected = true;
        online = false;
      };
      conn.on("error", offline).on("close", offline);
      const channel = await conn.createConfirmChannel();
      channel.on("error", offline).on("close", offline);
      await channel.assertQueue(queue, { durable: true });
      await channel.prefetch(12);
      await channel.consume(queue, (msg) => {
        if (!msg) offline();
        else void consume(channel, msg);
      });
      online = true;
      let tick = 0;
      while (!disconnected) {
        await dispatch(channel);
        if (tick++ % 10 === 0) await updateGauge();
        await delay(200);
      }
    } catch {
      console.error("Despacho pausado. Nova tentativa em dois segundos.");
    } finally {
      online = false;
      await updateGauge().catch(() => {});
      if (conn) await conn.close().catch(() => {});
    }
    await delay(2000);
  }
}
void worker();
async function updateGauge() {
  const { rows } = await pgPool.query(
    "SELECT count(*)::int AS pending FROM events WHERE confirmed_at IS NULL",
  );
  pending.record(rows[0].pending);
}
async function summary() {
  const { rows } =
    await pgPool.query(`SELECT count(*)::int AS accepted, count(confirmed_at)::int AS confirmed,
   count(*) FILTER (WHERE confirmed_at IS NULL)::int AS pending,
   coalesce(sum(attempts),0)::int AS attempts FROM events`);
  return { ...rows[0], broker: online, cache: cache.isReady };
}
const match = "company=$1 AND branch=$2 AND ref=$3";
async function accept(input) {
  const fields = event(input);
  if (!fields) return [400, { error: "Evento inválido." }];
  const inserted = await pgPool.query(
    "INSERT INTO events(company,branch,ref,kind,cents) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id",
    fields,
  );
  if (!inserted.rowCount) {
    const replay = await pgPool.query(
      "SELECT id FROM events WHERE " + match + " AND kind=$4 AND cents=$5",
      fields,
    );
    if (!replay.rowCount) {
      record("conflict");
      return [409, { error: "Chave com outro conteúdo." }];
    }
    record("duplicate");
    return [202, { id: replay.rows[0].id, duplicate: true }];
  }
  record("accepted");
  return [202, { id: inserted.rows[0].id, duplicate: false }];
}
async function receipt(query) {
  const id = scope(Object.fromEntries(query));
  if (!id || query.size !== 3) return [400, { error: "Chave inválida." }];
  const key = cachePrefix + ":receipt:" + JSON.stringify(id);
  if (cache.isReady) {
    const hit = await cache.get(key).catch(() => null);
    if (hit) return [200, { ...JSON.parse(hit), source: "redis" }];
  }
  const { rows } = await pgPool.query(
    "SELECT id,kind,cents,attempts,confirmed_at FROM events WHERE " + match,
    id,
  );
  const row = rows[0];
  if (!row) return [404, { error: "Evento ausente." }];
  const data = {
    id: row.id,
    status: row.confirmed_at ? "confirmed" : "pending",
    kind: row.kind,
    cents: Number(row.cents),
    attempts: row.attempts,
    confirmedAt: row.confirmed_at,
  };
  if (cache.isReady && row.confirmed_at)
    await cache.set(key, JSON.stringify(data), { EX: 60 }).catch(() => {});
  return [200, { ...data, source: "postgres" }];
}
async function route(req, path) {
  if (req.method === "GET" && path.pathname === "/health") {
    await pgPool.query("SELECT 1");
    return [
      online ? 200 : 503,
      { ok: online, broker: online, cache: cache.isReady },
    ];
  }
  if (!(await authorized(req)))
    return [401, { error: "Identidade de serviço obrigatória." }];
  if (req.method === "GET" && path.pathname === "/summary")
    return [200, await summary()];
  if (req.method === "GET" && path.pathname === "/receipts")
    return receipt(path.searchParams);
  if (req.method === "POST" && path.pathname === "/events") {
    if (req.headers["content-type"]?.split(";")[0] !== "application/json")
      return [415, {}];
    let bytes = 0;
    if (Number(req.headers["content-length"]) > 2048) return [413, {}];
    const parts = [];
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > 2048) return [413, {}];
      parts.push(chunk);
    }
    let data;
    try {
      data = JSON.parse(Buffer.concat(parts).toString());
    } catch {
      return [400, {}];
    }
    return accept(data);
  }
  return [404, {}];
}
const server = createServer(
  { requestTimeout: 10000, headersTimeout: 7000 },
  async (req, res) => {
    const start = performance.now();
    const span = tracer.startSpan("bridge.request");
    let result = [503, { ok: false }];
    let endpoint = "other";
    try {
      const path = new URL(req.url, "http://bridge");
      if (
        ["/events", "/receipts", "/summary", "/health"].includes(path.pathname)
      )
        endpoint = path.pathname;
      result = await route(req, path);
    } catch {
      span.setStatus({ code: 2 });
    }
    span.setAttribute("http.route", endpoint);
    span.setAttribute("http.response.status_code", result[0]);
    span.end();
    duration.record(performance.now() - start, { endpoint });
    res.writeHead(result[0], {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(result[1]));
  },
);
server.listen(3000, "0.0.0.0");
process.once("SIGTERM", async () => {
  server.close();
  await flush();
  process.exit(0);
});
