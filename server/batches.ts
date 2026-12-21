import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { type Actor, type Order, money, Problem } from "../shared.ts";
import { write as sale } from "./sales.ts";
import { move, order, parse, stage } from "./wms.ts";

const id = z.number().int().positive();
const label = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(/^[^\p{Cc}]+$/u);
const create = z.strictObject({
  customer: label,
  city: label,
  lines: z
    .array(z.strictObject({ productId: id, qty: id.max(10000) }))
    .min(2)
    .max(20),
});
const receive = z.strictObject({
  id,
  version: id,
  qty: id.max(10000),
  reason: z
    .string()
    .trim()
    .min(5)
    .max(240)
    .refine((s) => !s.includes("\0")),
});
const page = z.coerce.number().int().min(1).max(100000).default(1);
export type BatchLine = Pick<
  Order,
  "id" | "version" | "qty" | "unitCents" | "status"
> & {
  sku: string;
  name: string;
  returned: number;
};
export type BatchSummary = {
  id: number;
  customer: string;
  city: string;
  createdAt: number;
  parcels: number;
  active: number;
  delivered: number;
  inTransit: number;
  units: number;
  gross: number;
  returned: number;
  refund: number;
  net: number;
  status: string;
};
export type BatchList = { items: BatchSummary[]; total: number; page: number };
export type BatchCatalog = {
  products: { id: number; sku: string; name: string; cents: number }[];
  clients: { name: string; city: string }[];
};
export type BatchDetail = {
  group: BatchSummary;
  lines: BatchLine[];
  history: {
    id: number;
    orderId: number;
    qty: number;
    actor: string;
    at: number;
    reason: string;
    value: number;
  }[];
  historyTotal: number;
};

export function init(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS batches(
id INTEGER PRIMARY KEY, customer TEXT NOT NULL, city TEXT NOT NULL, createdAt INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS batch_lines(
orderId INTEGER PRIMARY KEY REFERENCES orders(id),batchId INTEGER NOT NULL REFERENCES batches(id));
CREATE INDEX IF NOT EXISTS batch_group ON batch_lines(batchId,orderId);
CREATE TABLE IF NOT EXISTS batch_returns(
id INTEGER PRIMARY KEY, orderId INTEGER NOT NULL REFERENCES batch_lines(orderId),
version INTEGER NOT NULL, qty INTEGER NOT NULL CHECK(qty>0),
reason TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,
UNIQUE(orderId,version));
CREATE INDEX IF NOT EXISTS batch_return_order ON batch_returns(orderId,id DESC);`);
}

function groupOrders(
  db: DatabaseSync,
  customer: string,
  city: string,
  createdAt: number,
  orderIds: number[],
) {
  const groupId = Number(
    db
      .prepare("INSERT INTO batches(customer,city,createdAt) VALUES(?,?,?)")
      .run(customer, city, createdAt).lastInsertRowid,
  );
  const add = db.prepare(
    "INSERT INTO batch_lines(batchId,orderId) VALUES(?,?)",
  );
  for (const orderId of orderIds) add.run(groupId, orderId);
  return { id: groupId, orderIds };
}

export function seed(db: DatabaseSync) {
  const sample = db
    .prepare(
      `SELECT a.customer,a.city,b.createdAt FROM orders a JOIN orders b ON a.customer=b.customer AND a.city=b.city
WHERE a.id=5 AND b.id=11 AND NOT EXISTS (SELECT 1 FROM batch_lines WHERE orderId IN (5,11))`,
    )
    .get() as Pick<Order, "customer" | "city" | "createdAt"> | undefined;
  if (sample)
    groupOrders(db, sample.customer, sample.city, sample.createdAt, [5, 11]);
}

type Group = Pick<BatchSummary, "id" | "customer" | "city" | "createdAt">;
function summarize(g: Group, lines: BatchLine[]): BatchSummary {
  const kept = lines.filter((l) => l.status !== "cancelled");
  const active = kept.length,
    delivered = kept.filter((l) => l.status === "delivered").length,
    inTransit = kept.filter((l) => l.status === "shipped").length;
  const gross = kept.reduce((sum, l) => sum + l.qty * l.unitCents, 0);
  const units = kept.reduce((sum, l) => sum + l.qty, 0);
  const returned = kept.reduce((sum, l) => sum + l.returned, 0);
  const refund = kept.reduce((sum, l) => sum + l.returned * l.unitCents, 0);
  const status = !active
    ? "Cancelado"
    : returned === units
      ? "Devolvido"
      : delivered === active
        ? returned
          ? "Devolução parcial"
          : "Entregue"
        : delivered
          ? "Entrega parcial"
          : inTransit === active
            ? "Em trânsito"
            : inTransit
              ? "Despacho parcial"
              : kept.every((l) => l.status === "confirmed")
                ? "Confirmado"
                : "Em preparação";
  return {
    ...g,
    parcels: lines.length,
    active,
    delivered,
    inTransit,
    units,
    gross,
    returned,
    refund,
    net: gross - refund,
    status,
  };
}
function listLines(db: DatabaseSync, ids: number[]) {
  return db
    .prepare(
      `SELECT l.batchId,o.id,o.qty,o.version,o.status,o.unitCents,p.name,p.sku,
coalesce((SELECT sum(qty) FROM batch_returns r WHERE r.orderId=o.id),0) returned
FROM batch_lines l JOIN orders o ON l.orderId=o.id JOIN products p ON p.id=o.productId
WHERE l.batchId IN (SELECT value FROM json_each(?)) ORDER BY o.id`,
    )
    .all(JSON.stringify(ids)) as (BatchLine & { batchId: number })[];
}
function requireRole(actor: Actor, ...roles: Actor["role"][]) {
  if (actor.role !== "admin" && !roles.includes(actor.role))
    throw new Problem(403, "Acesso restrito para esta operação.");
}
function detail(db: DatabaseSync, query: Record<string, string>): BatchDetail {
  const input = parse(
    z.strictObject({ id: z.coerce.number().int().positive(), page }),
    query,
  );
  const g = db.prepare("SELECT * FROM batches WHERE id=?").get(input.id) as
    Group | undefined;
  if (!g) throw new Problem(404, "Grupo não encontrado.");
  const lines = listLines(db, [input.id]);
  const source =
    " FROM batch_returns r JOIN orders o ON r.orderId=o.id JOIN batch_lines l ON l.orderId=o.id WHERE l.batchId=?";
  const history = db
    .prepare(
      "SELECT r.id,r.orderId,r.reason,r.qty,r.at,r.actor,r.qty*o.unitCents value" +
        source +
        " ORDER BY r.id DESC LIMIT 10 OFFSET ?",
    )
    .all(input.id, (input.page - 1) * 10) as BatchDetail["history"];
  const historyTotal = Number(
    db.prepare("SELECT count(*) n" + source).get(input.id)!.n,
  );
  return { group: summarize(g, lines), lines, history, historyTotal };
}

function list(db: DatabaseSync, query: Record<string, string>): BatchList {
  const input = parse(
    z.strictObject({ page, q: z.string().trim().max(120).default("") }),
    query,
  );
  const where = input.q
    ? ` WHERE instr(lower(printf('AG-%05d',b.id)||' '||b.customer||' '||b.city),lower(?))>0 OR EXISTS(
SELECT 1 FROM batch_lines l JOIN orders o ON o.id=l.orderId JOIN products p ON p.id=o.productId WHERE l.batchId=b.id AND instr(lower(printf('PV-%05d',o.id)||' '||p.sku),lower(?))>0)`
    : "";
  const args = input.q ? [input.q, input.q] : [];
  const groups = db
    .prepare(
      "SELECT b.* FROM batches b" +
        where +
        " ORDER BY b.id DESC LIMIT 10 OFFSET ?",
    )
    .all(...args, (input.page - 1) * 10) as Group[];
  const lines = listLines(
    db,
    groups.map((g) => g.id),
  );
  const total = Number(
    db.prepare("SELECT count(*) n FROM batches b" + where).get(...args)!.n,
  );
  return {
    items: groups.map((g) =>
      summarize(
        g,
        lines.filter((l) => l.batchId === g.id),
      ),
    ),
    total,
    page: input.page,
  };
}
export function read(
  db: DatabaseSync,
  actor: Actor,
  route: string,
  query: Record<string, string>,
): BatchList | BatchDetail | BatchCatalog {
  requireRole(actor, "sales", "tms", "viewer");
  if (route === "catalog") {
    requireRole(actor, "sales");
    return {
      products: db
        .prepare(
          "SELECT id,sku,name,cents FROM products ORDER BY name,sku LIMIT 500",
        )
        .all(),
      clients: db
        .prepare(
          "SELECT name,city FROM sales_clients ORDER BY name,city LIMIT 2500",
        )
        .all(),
    } as BatchCatalog;
  }
  if (route === "list") return list(db, query);
  if (route === "detail") return detail(db, query);
  throw new Problem(404, "Consulta de grupos desconhecida.");
}
export function write(
  db: DatabaseSync,
  actor: Actor,
  route: string,
  body: unknown,
) {
  if (route === "create") {
    requireRole(actor, "sales");
    const { customer, city, lines } = parse(create, body);
    const createdAt = Date.now();
    const ids = lines.map(
      (line) =>
        sale(db, actor, "create", { customer, city, ...line }) as {
          id: number;
        },
    );
    return groupOrders(
      db,
      customer,
      city,
      createdAt,
      ids.map((r) => r.id),
    );
  }
  if (route !== "return")
    throw new Problem(404, "Comando de grupo desconhecido.");
  requireRole(actor, "tms");
  const data = parse(receive, body);
  const doc = order(db, data.id, data.version, "delivered");
  const row = db
    .prepare(
      `SELECT l.batchId,coalesce(sum(r.qty),0) returned
FROM batch_lines l JOIN tms_shipments s ON s.orderId=l.orderId LEFT JOIN batch_returns r ON r.orderId=l.orderId
WHERE l.orderId=? AND s.deliveredAt IS NOT NULL GROUP BY l.batchId`,
    )
    .get(doc.id);
  if (!row)
    throw new Problem(
      409,
      "Esta remessa não pertence a um grupo com entrega comprovada.",
    );
  if (data.qty + Number(row.returned) > doc.qty)
    throw new Problem(
      409,
      "Quantidade acima do saldo disponível para devolução.",
    );
  const at = Date.now();
  if (
    !db
      .prepare(
        "UPDATE products SET stock=stock+?,version=version+1 WHERE id=? AND stock+?<=100000000",
      )
      .run(data.qty, doc.productId, data.qty).changes
  )
    throw new Problem(
      409,
      "A devolução excede o limite de estoque do produto.",
    );
  db.prepare(
    "INSERT INTO batch_returns(orderId,version,qty,reason,actor,at) VALUES(?,?,?,?,?,?)",
  ).run(doc.id, doc.version, data.qty, data.reason, actor.name, at);
  move(
    db,
    actor,
    "receive",
    doc.productId,
    data.qty,
    at,
    doc.id,
    "Devolução · " + data.reason,
  );
  const result = stage(db, doc, "delivered", at);
  return {
    ...result,
    batchId: Number(row.batchId),
    returned: data.qty + Number(row.returned),
  };
}

export function assistantGroups(db: DatabaseSync, phrase: string, pv: number) {
  const code = phrase.match(/\b(?:ag|grupo)\s*[-#]?\s*(\d{1,9})\b/)?.[1];
  const byReturn = /devolu|devolvid/.test(phrase) && !code && !pv;
  const byPartial = /entregas? parcia(?:l|is)/.test(phrase);
  const groups = db
    .prepare(
      "SELECT b.* FROM batches b WHERE (? IS NULL OR b.id=?) AND (?=0 OR EXISTS(SELECT 1 FROM batch_lines l WHERE l.batchId=b.id AND l.orderId=?))" +
        (byReturn
          ? " AND EXISTS(SELECT 1 FROM batch_lines l JOIN batch_returns r ON r.orderId=l.orderId WHERE l.batchId=b.id)"
          : "") +
        (byPartial
          ? " AND EXISTS(SELECT 1 FROM batch_lines l JOIN orders o ON o.id=l.orderId WHERE l.batchId=b.id AND o.status='delivered') AND EXISTS(SELECT 1 FROM batch_lines l JOIN orders o ON o.id=l.orderId WHERE l.batchId=b.id AND o.status NOT IN ('delivered','cancelled'))"
          : "") +
        " ORDER BY b.id DESC LIMIT 6",
    )
    .all(code ?? null, code ?? null, pv, pv) as Group[];
  const lines = listLines(
    db,
    groups.map((g) => g.id),
  );

  return groups.map((g) => {
    const entries = lines.filter((l) => l.batchId === g.id),
      s = summarize(g, entries);
    return {
      pv: entries[0]?.id || 0,
      text: [
        "AG-" + String(g.id).padStart(5, "0"),
        s.customer,
        s.status,
        s.delivered + " de " + s.active + " entregues",
        "Devoluções de " + s.returned + " un. (" + money(s.refund) + ")",
        "Líquido físico de " + money(s.net),
      ].join(" · "),
    };
  });
}
