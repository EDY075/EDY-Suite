import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { Problem, type Actor } from "../shared.ts";
import { parse, order, stage, text, page, params, move } from "./wms.ts";
const command = z.strictObject({
  id: z.number().int().positive(),
  version: z.number().int().positive(),
});
const day = 86_400_000;
export function init(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS tms_shipments(
 orderId INTEGER PRIMARY KEY REFERENCES orders(id),carrier TEXT NOT NULL,tracking TEXT UNIQUE NOT NULL,
 shippedAt INTEGER NOT NULL,dueAt INTEGER NOT NULL,deliveredAt INTEGER,proof TEXT,
 CHECK ((deliveredAt IS NULL)=(proof IS NULL)));
 CREATE TABLE IF NOT EXISTS tms_events(
 id INTEGER PRIMARY KEY,orderId INTEGER NOT NULL REFERENCES tms_shipments(orderId),kind TEXT NOT NULL,
 note TEXT NOT NULL,at INTEGER NOT NULL,actor TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS tms_order ON tms_events(orderId,id DESC);`);
}
function event(
  db: DatabaseSync,
  id: number,
  kind: string,
  note: string,
  at: number,
  actor: string,
) {
  db.prepare(
    "INSERT INTO tms_events(orderId,kind,note,at,actor) VALUES(?,?,?,?,?)",
  ).run(id, kind, note, at, actor);
}
export function seed(db: DatabaseSync) {
  for (const { id, status, createdAt } of db
    .prepare(
      "SELECT id,status,createdAt FROM orders WHERE status IN ('shipped','delivered')",
    )
    .all() as { id: number; status: string; createdAt: number }[]) {
    const done = status === "delivered",
      at = createdAt;
    const proof = "Recebido na doca 2 · conferência sem ressalvas";
    db.prepare("INSERT INTO tms_shipments VALUES(?,?,?,?,?,?,?)").run(
      id,
      id % 2 ? "Rota Centro" : "Via Sul",
      "EXP-" + (7100 + id),
      at,
      at + (id % 2 ? 4 : 2) * day,
      done ? at + day : null,
      done ? proof : null,
    );
    event(db, id, "ship", "Coleta no armazém", at, "Demonstração");
    if (done) event(db, id, "deliver", proof, at + day, "Demonstração");
    else if (id % 2 === 0)
      event(
        db,
        id,
        "incident",
        "Aguardando nova janela na doca.",
        at + 2 * day,
        "Demonstração",
      );
  }
}
export function read(
  db: DatabaseSync,
  _actor: Actor,
  route: string,
  raw: Record<string, string>,
) {
  if (route === "history") {
    const { id } = parse(
      z.strictObject({ id: z.coerce.number().int().positive() }),
      raw,
    );
    const shipment = db
      .prepare("SELECT * FROM tms_shipments WHERE orderId=?")
      .get(id);
    if (!shipment) throw new Problem(404, "Remessa não encontrada.");
    return {
      shipment,
      events: db
        .prepare("SELECT * FROM tms_events WHERE orderId=? ORDER BY id DESC")
        .all(id),
    };
  }
  if (route !== "orders")
    throw new Problem(404, "Consulta de remessa desconhecida.");
  const query = parse(params, raw);
  const now = Date.now();
  const stats = db
    .prepare(
      `SELECT count(*) FILTER(WHERE o.status='picked') picked,count(*) FILTER(WHERE o.status='shipped') shipped,
 count(*) FILTER(WHERE o.status='shipped' AND s.dueAt<?) late,count(*) FILTER(WHERE o.status='delivered') delivered
 FROM orders o LEFT JOIN tms_shipments s ON s.orderId=o.id WHERE o.status IN ('picked','shipped','delivered')`,
    )
    .get(now);
  const status = query.status
    ? parse(z.enum(["picked", "shipped", "delivered", "late"]), query.status)
    : "";
  const args = [query.q];
  let where = `FROM orders o JOIN products p ON p.id=o.productId LEFT JOIN tms_shipments s ON s.orderId=o.id
 WHERE o.status IN ('picked','shipped','delivered') AND instr(lower(printf('PV-%05d',o.id)||' '||o.customer||' '||o.city||' '||p.sku||' '||coalesce(s.tracking,'')||' '||coalesce(s.carrier,'')),lower(?))>0`;
  if (status === "late") {
    where += " AND o.status='shipped' AND s.dueAt<CAST(? AS INTEGER)";
    args.push(String(now));
  } else if (status) {
    where += " AND o.status=?";
    args.push(status);
  }
  return {
    stats,
    ...page(
      db,
      `o.*,p.name,p.sku,s.carrier,s.tracking,s.shippedAt,s.dueAt,s.deliveredAt,s.proof,
 (SELECT kind FROM tms_events e WHERE e.orderId=o.id ORDER BY e.id DESC LIMIT 1) lastKind`,
      where,
      "o.updatedAt DESC,o.id DESC",
      args,
      query,
    ),
  };
}
export function write(
  db: DatabaseSync,
  actor: Actor,
  route: string,
  raw: unknown,
) {
  if (!["admin", "tms"].includes(actor.role))
    throw new Problem(403, "Operação restrita à logística.");
  const at = Date.now();
  if (route === "ship") {
    const d = parse(
      command.extend({
        carrier: text(90),
        tracking: text(48)
          .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/)
          .transform((v) => v.toUpperCase()),
        days: z.number().int().min(1).max(90),
      }),
      raw,
    );
    const o = order(db, d.id, d.version, "picked");
    if (
      db
        .prepare("SELECT 1 FROM tms_shipments WHERE tracking=? OR orderId=?")
        .get(d.tracking, d.id)
    )
      throw new Problem(409, "Código de rastreio ou pedido já despachado.");
    if (
      !db
        .prepare(
          "UPDATE products SET stock=stock-?,reserved=reserved-?,version=version+1 WHERE id=? AND stock>=? AND reserved>=?",
        )
        .run(o.qty, o.qty, o.productId, o.qty, o.qty).changes
    )
      throw new Problem(409, "Reserva insuficiente para o despacho.");
    db.prepare(
      "INSERT INTO tms_shipments(orderId,carrier,tracking,shippedAt,dueAt) VALUES(?,?,?,?,?)",
    ).run(d.id, d.carrier, d.tracking, at, at + d.days * day);
    move(db, actor, "ship", o.productId, o.qty, at, o.id, d.tracking);
    event(db, o.id, "ship", d.carrier + " · " + d.tracking, at, actor.name);
    return stage(db, o, "shipped", at);
  }
  if (route === "event") {
    const d = parse(
      command.extend({
        note: text(320),
        kind: z.enum(["incident", "progress"]),
      }),
      raw,
    );
    const o = order(db, d.id, d.version, "shipped");
    event(db, d.id, d.kind, d.note, at, actor.name);
    return stage(db, o, "shipped", at);
  }
  if (route === "deliver") {
    const d = parse(command.extend({ proof: text(320).min(5) }), raw);
    const o = order(db, d.id, d.version, "shipped");
    if (
      !db
        .prepare(
          "UPDATE tms_shipments SET deliveredAt=?,proof=? WHERE orderId=? AND deliveredAt IS NULL",
        )
        .run(at, d.proof, d.id).changes
    )
      throw new Problem(409, "Confira a situação da remessa.");
    event(db, d.id, "deliver", d.proof, at, actor.name);
    return stage(db, o, "delivered", at);
  }
  throw new Problem(404, "Operação desconhecida.");
}
