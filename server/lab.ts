import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { Problem, orderNo, type Actor, type Order } from "../shared.ts";

const code = z
  .string()
  .trim()
  .regex(/^[A-Z0-9]{1,8}$/);
const scope = z.object({ company: code, branch: code });
const positive = z.number().int().positive();
const context = scope.extend({
  id: positive,
  version: positive,
  customerVersion: z.number().int().nonnegative(),
  skuVersion: z.number().int().nonnegative(),
});
const mapping = context
  .extend({
    client: code,
    store: code,
    product: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_.-]{1,30}$/),
  })
  .strict();
const query = scope
  .extend({
    tab: z.enum(["orders", "history", "issues"]).default("orders"),
    q: z.string().trim().max(100).default(""),
    offset: z.coerce.number().int().min(0).max(10000000).default(0),
  })
  .strict();
export type LabOrder = Order & {
  sku: string;
  name: string;
  company: string;
  branch: string;
  client: string;
  store: string;
  product: string;
  customerVersion: number;
  skuVersion: number;
  receiptId: number | null;
  recordedAt: number | null;
  operator: string | null;
  original: string | null;
};
export type LabRow = Omit<LabOrder, "original"> & {
  receipt: string | null;
  payload: ReturnType<typeof build>;
  issues: string[];
  snapshot: ReturnType<typeof build> | null;
};
export type LabPage = {
  items: LabRow[];
  total: number;
  counts: { all: number; issues: number; done: number; ready: number };
};

export function init(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS lab_clients(
  company TEXT NOT NULL,branch TEXT NOT NULL,customer TEXT NOT NULL,
  client TEXT NOT NULL,store TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(company,branch,customer));
 CREATE TABLE IF NOT EXISTS lab_products(
  company TEXT NOT NULL,branch TEXT NOT NULL,sku TEXT NOT NULL,
  product TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(company,branch,sku));
 CREATE TABLE IF NOT EXISTS lab_receipts(
  id INTEGER PRIMARY KEY,company TEXT NOT NULL,branch TEXT NOT NULL,
  orderId INTEGER NOT NULL REFERENCES orders(id),original TEXT NOT NULL,operator TEXT NOT NULL,
  recordedAt INTEGER NOT NULL,UNIQUE(company,branch,orderId));
 `);
}
export function seed(db: DatabaseSync) {
  db.exec(`
 INSERT OR IGNORE INTO lab_clients(company,branch,customer,client,store)
 SELECT '01','01',customer,printf('%06d',MIN(id)),'01' FROM orders GROUP BY customer;
 INSERT OR IGNORE INTO lab_products(company,branch,sku,product)
 SELECT '01','01',sku,printf('PRD%05d',id) FROM products WHERE id NOT IN (SELECT DISTINCT productId FROM orders WHERE id>4 EXCEPT SELECT DISTINCT productId FROM orders WHERE id<=4);
 `);
}

const from = `FROM orders o JOIN products p ON p.id=o.productId
 JOIN (SELECT ? AS company, ? AS branch) s
 LEFT JOIN lab_clients c ON c.company=s.company AND c.branch=s.branch AND c.customer=o.customer
 LEFT JOIN lab_products m ON m.company=s.company AND m.branch=s.branch AND m.sku=p.sku
 LEFT JOIN lab_receipts r ON r.company=s.company AND r.branch=s.branch AND r.orderId=o.id`;
const cols = `o.*,p.sku,p.name,s.company,s.branch,COALESCE(c.client,'') AS client, COALESCE(c.store,'') AS store,COALESCE(m.product,'') AS product,
 COALESCE(c.version,0) AS customerVersion, COALESCE(m.version,0) AS skuVersion,
 r.id AS receiptId,r.original,r.operator,r.recordedAt`;
const problem = `(o.status='cancelled' OR c.client IS NULL OR m.product IS NULL OR o.qty<=0 OR o.unitCents<=0 OR o.unitCents*o.qty>9007199254740991 OR
 (r.id IS NOT NULL AND (
 json_extract(r.original,'$.SC5.C5_CLIENTE')<>c.client OR
 json_extract(r.original,'$.SC5.C5_LOJACLI')<>c.store OR
 json_extract(r.original,'$.SC6[0].C6_PRODUTO')<>m.product OR
 json_extract(r.original,'$.SC6[0].C6_QTDVEN')<>o.qty OR
 json_extract(r.original,'$.valorUnitarioCentavos')<>o.unitCents)))`;

function build(i: LabOrder) {
  return {
    schema: "edy.lab.v1",
    empresa: i.company,
    filial: i.branch,
    origem: orderNo(i.id),
    SC5: { C5_CLIENTE: i.client, C5_LOJACLI: i.store },
    SC6: [
      {
        C6_ITEM: "01",
        C6_PRODUTO: i.product,
        C6_QTDVEN: i.qty,
        C6_PRCVEN: (i.unitCents / 100).toFixed(2),
      },
    ],
    valorUnitarioCentavos: i.unitCents,
    totalCentavos: i.qty * i.unitCents,
  };
}
function inspect(row: LabOrder): LabRow {
  const { original, ...rest } = row;
  const payload = build(row);
  const issues: string[] = [];
  if (row.status === "cancelled") issues.push("Pedido cancelado na origem.");
  if (!row.client || !row.store) issues.push("Vincule o cliente e a loja.");
  if (!row.product) issues.push("Defina o código do produto.");
  if (
    row.qty <= 0 ||
    row.unitCents <= 0 ||
    !Number.isSafeInteger(payload.totalCentavos)
  )
    issues.push("Confira a quantidade e o valor na origem.");
  if (original && original !== JSON.stringify(payload))
    issues.push(
      "O conteúdo mudou após a simulação. Confira a versão registrada.",
    );
  return {
    ...rest,
    payload,
    issues,
    receipt: row.receiptId
      ? "SIM-LAB-" + String(row.receiptId).padStart(6, "0")
      : null,
    snapshot: original ? JSON.parse(original) : null,
  };
}
export function get(
  db: DatabaseSync,
  ctx: z.infer<typeof scope> & { id: number },
) {
  const row = db
    .prepare("SELECT " + cols + " " + from + " WHERE o.id=?")
    .get(ctx.company, ctx.branch, ctx.id) as LabOrder | undefined;
  if (!row) throw new Problem(404, "Pedido inexistente.");
  return inspect(row);
}
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new Problem(
      400,
      "Confira a empresa, a filial, os códigos e a versão do pedido.",
    );
  return result.data;
}
export function read(
  db: DatabaseSync,
  _actor: Actor,
  route: string,
  input: Record<string, string>,
): LabPage {
  if (route !== "list") throw new Problem(404, "Consulta inexistente.");
  const { tab, q, company, branch, offset } = parse(query, input);
  const args = [company, branch];
  const condition =
    tab === "history" ? "r.id IS NOT NULL" : tab === "issues" ? problem : "1";
  const where =
    " WHERE " +
    condition +
    " AND instr(lower(printf('PV-%05d',o.id)||' '||o.customer||' '||p.sku||' '||p.name||' '||CASE WHEN r.id IS NOT NULL THEN printf('SIM-LAB-%06d',r.id) ELSE '' END),lower(?))>0";
  const counts = db
    .prepare(
      `SELECT count(*) AS "all",count(r.id) AS done,count(*) FILTER (WHERE ${problem}) AS issues,count(*) FILTER (WHERE NOT ${problem} AND r.id IS NULL) AS ready ${from}`,
    )
    .get(...args) as LabPage["counts"];
  const total = Number(
    db.prepare("SELECT count(*) " + from + where).get(...args, q)?.["count(*)"],
  );
  const order = tab === "history" ? "r.id DESC" : "o.id ASC";
  const rows = db
    .prepare(
      "SELECT " +
        cols +
        " " +
        from +
        where +
        " ORDER BY " +
        order +
        " LIMIT 15 OFFSET ?",
    )
    .all(...args, q, offset) as LabOrder[];
  return { counts, total, items: rows.map(inspect) };
}
export function write(
  db: DatabaseSync,
  actor: Actor,
  route: string,
  input: unknown,
): LabRow {
  if (actor.role !== "admin" && actor.role !== "lab")
    throw new Problem(403, "Acesso de laboratório obrigatório.");
  if (route !== "map" && route !== "simulate")
    throw new Problem(404, "Ação inexistente.");
  const data =
    route === "map" ? parse(mapping, input) : parse(context.strict(), input);
  const row = get(db, data);
  if (
    data.version !== row.version ||
    data.customerVersion !== row.customerVersion ||
    data.skuVersion !== row.skuVersion
  )
    throw new Problem(
      409,
      "O pedido ou o mapeamento mudou. Reabra a preparação.",
    );
  if (route === "map") {
    const d = parse(mapping, input);
    if (row.status === "cancelled") throw new Problem(409, "Pedido cancelado.");
    db.prepare(
      `INSERT INTO lab_clients(company,branch,customer,client,store) VALUES (?,?,?,?,?)
 ON CONFLICT(company,branch,customer) DO UPDATE SET client=excluded.client,store=excluded.store,version=version+1 WHERE client<>excluded.client OR store<>excluded.store`,
    ).run(d.company, d.branch, row.customer, d.client, d.store);
    db.prepare(
      `INSERT INTO lab_products(company,branch,sku,product) VALUES (?,?,?,?)
 ON CONFLICT(company,branch,sku) DO UPDATE SET product=excluded.product,version=version+1 WHERE product<>excluded.product`,
    ).run(d.company, d.branch, row.sku, d.product);
  } else {
    if (row.issues.length) throw new Problem(409, row.issues.join(" "));
    if (row.receipt) return row;
    db.prepare(
      "INSERT INTO lab_receipts(company,branch,orderId,original,operator,recordedAt) VALUES (?,?,?,?,?,?)",
    ).run(
      data.company,
      data.branch,
      data.id,
      JSON.stringify(row.payload),
      actor.name,
      Date.now(),
    );
  }
  return get(db, data);
}
