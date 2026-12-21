import type { DatabaseSync } from "node:sqlite";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { Problem, orderNo, type Actor, type Order } from "../shared.ts";
export function init(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS sales_clients(name TEXT,city TEXT, PRIMARY KEY(name,city));
CREATE TABLE IF NOT EXISTS sales_outbox(orderId INTEGER PRIMARY KEY REFERENCES orders(id),token TEXT UNIQUE NOT NULL,payload TEXT NOT NULL,job TEXT,at INTEGER NOT NULL);`);
}
export function seed(db: DatabaseSync) {
  db.exec(
    "INSERT OR IGNORE INTO sales_clients SELECT customer,city FROM orders",
  );
}
export function read(
  db: DatabaseSync,
  _: Actor,
  route: string,
  q: Record<string, string>,
) {
  if (route !== "list") throw new Problem(404, "Consulta inexistente.");
  const term =
    "%" +
    z
      .string()
      .max(100)
      .parse(q.q || "") +
    "%";
  const where =
    " FROM orders o JOIN products p ON o.productId=p.id LEFT JOIN sales_outbox x ON x.orderId=o.id WHERE customer LIKE ? OR sku LIKE ? OR printf('PV-%05d',o.id) LIKE ?";
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .parse(q.page || 1);
  return {
    orders: db
      .prepare(
        "SELECT o.*,p.name,p.sku,x.job,x.token IS NOT NULL sent" +
          where +
          " ORDER BY o.id DESC LIMIT 20 OFFSET ?",
      )
      .all(term, term, term, (page - 1) * 20),
    total: db.prepare("SELECT count(*) n" + where).get(term, term, term)!.n,
    clients: db
      .prepare("SELECT name,city FROM sales_clients ORDER BY name LIMIT 2500")
      .all(),
    products: db
      .prepare(
        "SELECT id,sku,name,cents,stock,reserved FROM products ORDER BY name LIMIT 500",
      )
      .all(),
  };
}
const name = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(/^[^\p{Cc}]+$/u);
const command = z.strictObject({
  id: z.number().int().positive(),
  version: z.number().int().positive(),
});
export function write(
  db: DatabaseSync,
  _: Actor,
  route: string,
  body: unknown,
) {
  if (route === "import") {
    const { csv } = z.strictObject({ csv: z.string().max(500000) }).parse(body);
    let rows: unknown;
    try {
      rows = parse(csv, {
        columns: true,
        bom: true,
        skip_empty_lines: true,
        trim: true,
        max_record_size: 12000,
      });
    } catch {
      throw new Problem(400, "CSV inválido. Exporte empresas pelo CRM.");
    }
    const list = z
      .array(z.object({ nome: name, cidade: name }))
      .min(1)
      .max(1000)
      .parse(rows);
    let added = 0;
    const put = db.prepare("INSERT OR IGNORE INTO sales_clients VALUES(?,?)");
    for (const c of list) added += Number(put.run(c.nome, c.cidade).changes);
    return { added, total: list.length };
  }
  if (route === "create") {
    const v = z
      .strictObject({
        customer: name,
        city: name,
        qty: z.number().int().min(1).max(10000),
        productId: z.number().int().positive(),
      })
      .parse(body);
    const p = db
      .prepare("SELECT cents FROM products WHERE id=?")
      .get(v.productId);
    if (!p) throw new Problem(404, "Produto indisponível.");
    db.prepare("INSERT OR IGNORE INTO sales_clients VALUES(?,?)").run(
      v.customer,
      v.city,
    );
    const now = Date.now();
    return {
      id: Number(
        db
          .prepare(
            "INSERT INTO orders(customer,city,qty,productId,unitCents,status,createdAt,updatedAt) VALUES(?,?,?,?,?,'confirmed',?,?)",
          )
          .run(v.customer, v.city, v.qty, v.productId, p.cents, now, now)
          .lastInsertRowid,
      ),
      version: 1,
    };
  }
  const { id, version } = command.parse(body);
  const o = db.prepare("SELECT * FROM orders WHERE id=?").get(id) as
    Order | undefined;
  if (!o || o.version !== version || o.status === "cancelled")
    throw new Problem(409, "Pedido indisponível ou alterado. Atualize a tela.");
  if (route === "cancel") {
    if (
      o.status !== "confirmed" ||
      db
        .prepare(
          "SELECT 1 FROM sales_outbox WHERE orderId=? UNION ALL SELECT 1 FROM eai_sales WHERE orderId=?",
        )
        .get(id, id)
    )
      throw new Problem(
        409,
        "Cancelamento exige pedido livre de reserva e envio.",
      );
    db.prepare(
      "UPDATE orders SET status='cancelled',updatedAt=?,version=version+1 WHERE id=?",
    ).run(Date.now(), id);
    return { id };
  }
  if (route === "send") {
    db.prepare("INSERT OR IGNORE INTO sales_outbox VALUES(?,?,?,NULL,?)").run(
      id,
      crypto.randomUUID(),
      JSON.stringify({
        pedido: orderNo(id),
        cliente: o.customer,
        valor: (o.qty * o.unitCents) / 100,
      }),
      Date.now(),
    );
    return { id };
  }
  throw new Problem(404, "Ação inexistente.");
}
