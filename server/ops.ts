import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { areas, Problem, type Actor } from "../shared.ts";
import { measure } from "./control.ts";
import { z } from "zod";
export function init(db: DatabaseSync) {
  db.exec(`CREATE INDEX IF NOT EXISTS audit_area ON audit(area,id DESC);
CREATE TABLE IF NOT EXISTS ops_attempts(orderId INTEGER PRIMARY KEY REFERENCES orders(id), attempts INTEGER NOT NULL DEFAULT 0,lastAt INTEGER,acceptedAt INTEGER);
CREATE TABLE IF NOT EXISTS ops_events(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,actor TEXT NOT NULL,kind TEXT NOT NULL,status INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ops_at ON ops_events(at);
CREATE INDEX IF NOT EXISTS ops_pending ON sales_outbox(at) WHERE job IS NULL;`);
}
export function totals(db: DatabaseSync) {
  const now = Date.now();
  return db
    .prepare(
      `SELECT (SELECT count(*) FROM sales_outbox WHERE job IS NULL) pending,
 (SELECT count(*) FROM sales_outbox WHERE job IS NOT NULL) accepted,
 (SELECT count(*) FROM tasks WHERE done IS NULL) tasks,
 (SELECT count(*) FROM tms_shipments WHERE deliveredAt IS NULL AND dueAt<?) delayed,
 (SELECT count(*) FROM products p WHERE p.reserved<>coalesce((SELECT sum(qty) FROM orders o WHERE o.productId=p.id AND status IN ('reserved','picked')),0)) mismatches,
 (SELECT count(*) FROM ops_events WHERE at>=? AND status>=400) errors,
 (SELECT count(*) FROM audit WHERE at>=?) writes`,
    )
    .get(now, now - 86400000, now - 86400000)!;
}
export function overview(
  db: DatabaseSync,
  actor: Actor,
  query: Record<string, string>,
) {
  if (actor.role !== "admin")
    throw new Problem(403, "Perfil de administração necessário.");
  const q = z
    .strictObject({
      area: z.enum(areas).optional(),
      before: z.coerce.number().int().positive().optional(),
    })
    .parse(query);
  const conditions = ["id<?"];
  const args: (string | number)[] = [q.before || Number.MAX_SAFE_INTEGER];
  if (q.area) {
    conditions.push("area=?");
    args.push(q.area);
  }
  const audit = db
    .prepare(
      "SELECT id,actor,area,route,ref,at FROM audit WHERE " +
        conditions.join(" AND ") +
        " ORDER BY id DESC LIMIT 26",
    )
    .all(...args);
  const outbox = db
    .prepare(
      `SELECT orderId,job,x.at,attempts,lastAt,acceptedAt,o.version FROM sales_outbox x LEFT JOIN ops_attempts USING(orderId) JOIN orders o ON o.id=x.orderId ORDER BY job IS NOT NULL,x.at DESC LIMIT 50`,
    )
    .all();
  const events = db
    .prepare(
      "SELECT id,at,actor,kind,status FROM ops_events ORDER BY id DESC LIMIT 20",
    )
    .all();
  const journeys = db
    .prepare(
      `SELECT r.id,r.orderId,r.next,e.at,e.title,e.failed,e.ref FROM scenario_runs r
  JOIN scenario_events e ON e.runId=r.id AND r.version=e.version
  ORDER BY e.failed DESC,e.at DESC,r.id DESC LIMIT 30`,
    )
    .all();
  return {
    journeys,
    at: Date.now(),
    tenant: actor.tenant || "default",
    stats: totals(db),
    audit: audit.slice(0, 25),
    more: audit.length > 25,
    outbox,
    events,
  };
}
export function observe(app: FastifyInstance, emit: boolean) {
  const scope = new WeakMap<
    FastifyRequest,
    { db: DatabaseSync; actor: Actor }
  >();
  app.addHook("onResponse", async (r, p) => {
    const url = r.routeOptions.url;
    if (!url?.startsWith("/api/")) return;
    const current = scope.get(r);
    const location = p.getHeader("location");
    const status =
      location === "/?auth=denied"
        ? 403
        : location === "/?auth=unavailable"
          ? 503
          : p.statusCode;
    const auth = url.startsWith("/api/auth/");
    if (current) measure(current.db, p.elapsedTime, status);
    if (!current && !auth && status < 400) return;
    if (!auth && status < 400 && (!emit || r.method !== "POST")) return;
    if (url === "/api/auth/options") return;
    const actor = current?.actor;
    const meta = r.params as Record<string, string> | undefined;
    const area = areas.find((a) => a === meta?.area);
    const path = auth ? url.slice(10) : area || "api";
    const log = {
      event: auth ? "identity" : "api",
      at: Date.now(),
      tenant: actor ? actor.tenant || "default" : null,
      actor: actor?.id || "anonymous",
      scope: path,
      method: r.method,
      status,
      requestId: r.id,
      elapsedMs: Math.round(p.elapsedTime),
    };
    if (emit) process.stdout.write(JSON.stringify(log) + "\n");
    if (current && (auth || status >= 400)) {
      const db = current.db;
      db.prepare(
        "INSERT INTO ops_events(at,actor,kind,status) VALUES(?,?,?,?)",
      ).run(log.at, log.actor, path, status);
      db.exec(
        "DELETE FROM ops_events WHERE id <= (SELECT max(id)-5000 FROM ops_events)",
      );
    }
  });
  return (r: FastifyRequest, db: DatabaseSync, actor: Actor) =>
    scope.set(r, { db, actor });
}
export function prometheus(db: DatabaseSync) {
  return Object.entries(totals(db))
    .map(
      ([k, v]) =>
        "# TYPE edy_suite_" +
        k +
        " gauge\nedy_suite_" +
        k +
        " " +
        String(v) +
        "\n",
    )
    .join("");
}
