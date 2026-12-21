import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { Problem, type Actor, type Order, type Product } from "../shared.ts";

const id = z.number().int().positive();
const baseCommand = z.strictObject({ id, version: id });
const qty = id.max(1_000_000);
export const text = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((s) => !s.includes("\0"));
export function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new Problem(400, "Confira os campos e os limites informados.");
  return result.data;
}
export function init(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS wms_moves(
 id INTEGER PRIMARY KEY,productId INTEGER NOT NULL REFERENCES products(id),orderId INTEGER REFERENCES orders(id),kind TEXT NOT NULL,
 qty INTEGER NOT NULL,stock INTEGER NOT NULL,reserved INTEGER NOT NULL,actor TEXT NOT NULL,note TEXT NOT NULL,at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS wms_product ON wms_moves(productId,id DESC);
 CREATE INDEX IF NOT EXISTS wms_queue ON orders(status,updatedAt DESC,id DESC);`);
}
export function seed(db: DatabaseSync) {
  db.prepare(
    "INSERT INTO wms_moves (productId,kind,qty,stock,reserved,actor,note,at) SELECT id,'opening',stock,stock,reserved,'Demonstração','Inventário inicial',? FROM products",
  ).run(Date.now() - 14 * 86400000);
}
export const params = z.strictObject({
  q: z.string().trim().max(100).default(""),
  status: z.string().optional(),
  offset: z.coerce.number().int().min(0).max(1e7).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});
export function page(
  db: DatabaseSync,
  select: string,
  from: string,
  sort: string,
  args: string[],
  query: z.output<typeof params>,
) {
  const items = db
    .prepare(
      "SELECT " +
        select +
        " " +
        from +
        " ORDER BY " +
        sort +
        " LIMIT ? OFFSET ?",
    )
    .all(...args, query.limit, query.offset);
  const total = db.prepare("SELECT count(*) AS n " + from).get(...args)!.n;
  return { items, total };
}
export function read(
  db: DatabaseSync,
  _actor: Actor,
  route: string,
  raw: Record<string, string>,
) {
  const query = parse(params, raw);
  const stats = db
    .prepare(
      `SELECT coalesce(sum(stock),0) stock,coalesce(sum(reserved),0) reserved,count(*) products,
 (SELECT count(*) FROM orders WHERE status='confirmed') confirmed,
 (SELECT count(*) FROM orders WHERE status='reserved') waiting,
 (SELECT count(*) FROM orders WHERE status='picked') picked FROM products`,
    )
    .get();
  const args = [query.q];
  const match = "p.sku||' '||p.name||' '||p.location";
  if (route === "orders") {
    const stage = query.status
      ? parse(z.enum(["confirmed", "reserved", "picked"]), query.status)
      : "";
    if (stage) args.push(stage);
    return {
      stats,
      ...page(
        db,
        "o.*,p.name,p.sku,p.location,p.stock,p.reserved",
        `FROM orders o JOIN products p ON o.productId=p.id WHERE o.status IN ('confirmed','reserved','picked') AND instr(lower(${match}||' '||o.customer||' '||printf('PV-%05d',o.id)),lower(?))>0` +
          (stage ? " AND o.status=?" : ""),
        "o.updatedAt DESC,o.id DESC",
        args,
        query,
      ),
    };
  }
  if (route === "products")
    return {
      stats,
      ...page(
        db,
        "p.*",
        `FROM products p WHERE instr(lower(${match}),lower(?))>0`,
        "p.location,p.sku",
        args,
        query,
      ),
    };
  if (route === "history")
    return {
      stats,
      ...page(
        db,
        "m.*,p.name,p.sku",
        `FROM wms_moves m JOIN products p ON m.productId=p.id WHERE instr(lower(${match}||' '||m.note||' '||coalesce(printf('PV-%05d',m.orderId),'')),lower(?))>0`,
        "m.id DESC",
        args,
        query,
      ),
    };
  throw new Problem(404, "Consulta de estoque desconhecida.");
}
export function order(
  db: DatabaseSync,
  i: number,
  version: number,
  expected: Order["status"],
) {
  const o = db.prepare("SELECT * FROM orders WHERE id=?").get(i) as
    Order | undefined;
  if (!o) throw new Problem(404, "Pedido não encontrado.");
  if (o.status !== expected || o.version !== version)
    throw new Problem(
      409,
      "O pedido mudou. Atualize a lista e confira a etapa.",
    );
  return o;
}
export function stage(
  db: DatabaseSync,
  o: Order,
  status: Order["status"],
  at: number,
) {
  const result = db
    .prepare(
      "UPDATE orders SET status=?, version=version+1,updatedAt=? WHERE id=? AND version=?",
    )
    .run(status, at, o.id, o.version);
  if (!result.changes) throw new Problem(409, "O pedido foi alterado.");
  return { id: o.id, status, version: o.version + 1 };
}
export function move(
  db: DatabaseSync,
  actor: Actor,
  kind: string,
  productId: number,
  qty: number,
  at: number,
  orderId: number | null = null,
  note = "",
) {
  db.prepare(
    `INSERT INTO wms_moves(productId,orderId,kind,qty,stock,reserved,actor,note,at)
 SELECT id,?,?,?,stock,reserved,?,?,? FROM products WHERE id=?`,
  ).run(orderId, kind, qty, actor.name, note, at, productId);
}
export function write(
  db: DatabaseSync,
  actor: Actor,
  route: string,
  raw: unknown,
) {
  if (!["admin", "wms"].includes(actor.role))
    throw new Problem(403, "Operação restrita ao armazém.");
  const at = Date.now();
  if (route === "create") {
    const d = parse(
      z.strictObject({
        sku: text(40)
          .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
          .transform((x) => x.toUpperCase()),
        location: text(50),
        name: text(100),
        cents: id.max(99_999_999),
        qty: z.number().int().min(0).max(1000000),
      }),
      raw,
    );
    const created = db
      .prepare(
        "INSERT INTO products(sku,name,location,stock,reserved,cents,version) VALUES(?,?,?,?,0,?,1) ON CONFLICT(sku) DO NOTHING",
      )
      .run(d.sku, d.name, d.location, d.qty, d.cents);
    if (!created.changes)
      throw new Problem(409, "Já existe um produto com este SKU.");
    const key = Number(created.lastInsertRowid);
    move(db, actor, "opening", key, d.qty, at);
    return { id: key, version: 1 };
  }
  if (route === "receive") {
    const d = parse(baseCommand.extend({ qty, note: text(160) }), raw);
    const p = db
      .prepare(
        "UPDATE products SET stock=stock+?,version=version+1 WHERE id=? AND version=? AND stock+?<=100000000 RETURNING *",
      )
      .get(d.qty, d.id, d.version, d.qty) as Product | undefined;
    if (!p)
      throw new Problem(
        409,
        "Saldo alterado ou acima do limite. Confira o produto.",
      );
    move(db, actor, route, d.id, d.qty, at, null, d.note);
    return p;
  }
  if (!["reserve", "release", "pick"].includes(route))
    throw new Problem(404, "Operação desconhecida.");
  const d = parse(baseCommand, raw);
  const o = order(
    db,
    d.id,
    d.version,
    route === "reserve" ? "confirmed" : "reserved",
  );
  if (route === "reserve") {
    if (
      !db
        .prepare(
          "UPDATE products SET reserved=reserved+?,version=version+1 WHERE id=? AND stock-reserved>=?",
        )
        .run(o.qty, o.productId, o.qty).changes
    )
      throw new Problem(
        409,
        "Saldo disponível insuficiente. Registre uma entrada antes de reservar.",
      );
  } else {
    const delta = route === "release" ? o.qty : 0;
    if (
      !db
        .prepare(
          "UPDATE products SET reserved=reserved-?,version=version+1 WHERE id=? AND reserved>=?",
        )
        .run(delta, o.productId, o.qty).changes
    )
      throw new Problem(409, "Reserva insuficiente para esta operação.");
  }
  move(db, actor, route, o.productId, o.qty, at, o.id);
  return stage(
    db,
    o,
    route === "reserve"
      ? "reserved"
      : route === "release"
        ? "confirmed"
        : "picked",
    at,
  );
}
