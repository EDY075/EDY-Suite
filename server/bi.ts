import type { DatabaseSync } from "node:sqlite";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { Problem, type Actor, type Order } from "../shared.ts";
import { init as initBatches } from "./batches.ts";

export function init(db: DatabaseSync) {
  initBatches(db);
  db.exec(`CREATE TABLE IF NOT EXISTS bi_feeds(
    source TEXT PRIMARY KEY CHECK(source IN ('enterprise','helpdesk')),version INTEGER NOT NULL,
    at INTEGER NOT NULL,total INTEGER NOT NULL,open INTEGER NOT NULL,critical INTEGER NOT NULL,
    cents INTEGER NOT NULL,dueCents INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS bi_fiscal_arrival ON fiscal_notes(createdAt);`);
}
export function seed(_db: DatabaseSync) {}

const source = z.enum(["enterprise", "helpdesk"]);
type Source = z.infer<typeof source>;
const empty = { total: 0, open: 0, critical: 0, cents: 0, dueCents: 0 };
type Feed = typeof empty & { source: Source; version: number; at: number };
const code = z.string().trim().min(1).max(100);
const envelope = z.object({
  schemaVersion: z.literal(1),
  source: z.literal("edy-helpdesk"),
  dataset: z.literal("Tickets"),
  generatedAt: z.iso.datetime(),
  recordCount: z.number().int().nonnegative(),
  records: z
    .array(
      z.object({
        ticketCode: code,
        status: z.enum([
          "New",
          "Assigned",
          "InProgress",
          "WaitingUser",
          "WaitingThirdParty",
          "Resolved",
          "Closed",
        ]),
        priority: z.enum(["Low", "Medium", "High", "Critical"]),
      }),
    )
    .max(5000),
});
function tickets(text: string) {
  const parsed = envelope.parse(JSON.parse(text.replace(/^\uFEFF/, "")));
  const { records, recordCount } = parsed;
  if (
    recordCount !== records.length ||
    new Set(records.map((r) => r.ticketCode)).size !== recordCount
  )
    throw new Problem(400, "Confira a quantidade e a numeração dos chamados.");
  const active = records.filter(
    (r) => r.status !== "Resolved" && r.status !== "Closed",
  );
  return {
    ...empty,
    total: recordCount,
    open: active.length,
    critical: active.filter((r) => r.priority === "Critical").length,
  };
}
const cents = z
  .string()
  .trim()
  .regex(/^\d{1,10}([.,]\d{1,2})?$/)
  .transform((value) => {
    const [whole, frac = ""] = value.split(/[.,]/);
    return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  });
const headers = [
  "Pedido",
  "Cliente",
  "Data",
  "Vencimento",
  "Total (R$)",
  "Saldo (R$)",
  "Situação",
];
function sales(text: string) {
  const [header, ...rows]: string[][] = parse(text, {
    bom: true,
    delimiter: ";",
    skip_empty_lines: true,
    max_record_size: 8192,
  });
  if (
    !header ||
    header.length !== headers.length ||
    headers.some((name, i) => name !== header[i]) ||
    !rows.length ||
    rows.length > 5000
  )
    throw new Problem(
      400,
      "Exporte até 5.000 vendas com o cabeçalho original do Enterprise.",
    );
  const ids = new Set<string>();
  const report = { ...empty, total: rows.length };
  for (const row of rows) {
    const id = code.parse(row[0]);
    const value = cents.parse(row[4]),
      due = cents.parse(row[5]);
    const state = z.enum(["aberta", "faturada", "cancelada"]).parse(row[6]);
    if (ids.has(id) || due > value || (state !== "faturada" && due !== 0))
      throw new Problem(400, "Confira a numeração e o saldo das vendas.");
    ids.add(id);
    if (state === "aberta") report.open++;
    if (state === "faturada") {
      report.cents += value;
      report.dueCents += due;
    }
  }
  return report;
}
export function write(
  db: DatabaseSync,
  actor: Actor,
  route: string,
  body: unknown,
) {
  if (actor.role !== "admin")
    throw new Problem(403, "Somente administradores importam dados.");
  if (route !== "import") throw new Problem(404, "Ação desconhecida.");
  const input = z
    .strictObject({
      source,
      version: z.number().int().nonnegative(),
      content: z.string().min(1).max(450000),
    })
    .safeParse(body);
  if (!input.success)
    throw new Problem(
      400,
      "Confira a origem, a versão e o tamanho do arquivo.",
    );
  const { source: key, version, content } = input.data;
  let aggregate: typeof empty;
  try {
    aggregate = key === "helpdesk" ? tickets(content) : sales(content);
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(
      400,
      key === "helpdesk"
        ? "Use o JSON de Tickets v1 do Help Desk."
        : "Use o CSV de vendas exportado pelo Enterprise.",
    );
  }
  const values = [
    Date.now(),
    aggregate.total,
    aggregate.open,
    aggregate.critical,
    aggregate.cents,
    aggregate.dueCents,
  ];
  const changed =
    version === 0
      ? db
          .prepare(
            "INSERT INTO bi_feeds(source,version,at,total,open,critical,cents,dueCents) VALUES(?,1,?,?,?,?,?,?) ON CONFLICT(source) DO NOTHING",
          )
          .run(key, ...values)
      : db
          .prepare(
            "UPDATE bi_feeds SET version=version+1,at=?,total=?,open=?,critical=?,cents=?,dueCents=? WHERE source=? AND version=?",
          )
          .run(...values, key, version);
  if (!changed.changes)
    throw new Problem(
      409,
      "A fonte foi atualizada por outra sessão. Atualize o painel e tente de novo.",
    );
  return { id: key, version: version + 1, total: aggregate.total };
}
type Amounts = { count: number; cents: number };
type Stage = Amounts & { status: Order["status"] };
type Stock = { stock: number; reserved: number };
type Fiscal = {
  status: "pending" | "divergent" | "escalated" | "checked";
  count: number;
};
export function read(
  db: DatabaseSync,
  actor: Actor,
  route: string,
  query: Record<string, string>,
) {
  if (!["admin", "viewer"].includes(actor.role))
    throw new Problem(403, "Acesso restrito.");
  if (route !== "summary") throw new Problem(404, "Consulta desconhecida.");
  const q = z
    .strictObject({ days: z.enum(["1", "7", "30"]).default("7") })
    .safeParse(query);
  if (!q.success) throw new Problem(400, "Escolha 1, 7 ou 30 dias.");
  const days = Number(q.data.days);
  const now = Date.now(),
    start = now - days * 86400000,
    buckets = days === 1 ? 6 : days === 7 ? 7 : 10,
    stride = (now - start) / buckets;
  const stages = db
    .prepare(
      "SELECT status,count(*) count,sum(qty*unitCents) cents FROM orders WHERE createdAt>? AND createdAt<=? GROUP BY status",
    )
    .all(start, now) as Stage[];
  const timeline = Array.from({ length: buckets }, (_, i) => ({
    end: start + (i + 1) * stride,
    count: 0,
    cents: 0,
  }));
  const rows = db
    .prepare(
      `SELECT CAST((createdAt-?-1)/? AS INTEGER) idx,count(*) count,sum(qty*unitCents) cents FROM orders
 WHERE createdAt>? AND createdAt<=? AND status!='cancelled' GROUP BY idx`,
    )
    .all(start, stride, start, now) as (Amounts & { idx: number })[];
  for (const row of rows)
    timeline[row.idx] = {
      end: timeline[row.idx].end,
      count: row.count,
      cents: row.cents,
    };
  const stock = db
    .prepare(
      "SELECT coalesce(sum(stock),0) stock,coalesce(sum(reserved),0) reserved FROM products",
    )
    .get() as Stock;
  const products = db
    .prepare(
      "SELECT sku,name,stock,reserved FROM products WHERE stock>0 ORDER BY 1.0*reserved/stock DESC,reserved DESC,sku LIMIT 5",
    )
    .all() as (Stock & { sku: string; name: string })[];
  const fiscal = db
    .prepare(
      "SELECT status,count(*) count FROM fiscal_notes WHERE createdAt>? AND createdAt<=? GROUP BY status",
    )
    .all(start, now) as Fiscal[];
  const feeds: Partial<Record<Source, Feed>> = {};
  for (const feed of db.prepare("SELECT * FROM bi_feeds").all() as Feed[])
    feeds[feed.source] = feed;
  const count = (s: Stage["status"]) =>
    stages.find((r) => r.status === s)?.count || 0;
  const totals = {
    orders: timeline.reduce((n, t) => n + t.count, 0),
    cents: timeline.reduce((n, t) => n + t.cents, 0),
    shipped: count("shipped"),
    delivered: count("delivered"),
    ...stock,
    notes: fiscal.reduce((n, t) => n + t.count, 0),
    unchecked: fiscal.reduce(
      (n, t) => n + (t.status === "checked" ? 0 : t.count),
      0,
    ),
  };
  if (!Number.isSafeInteger(totals.cents))
    throw new Problem(
      400,
      "Use um período menor para manter a precisão dos valores.",
    );
  // Somar devoluções separadamente evita multiplicar o bruto de uma parcela.
  const returned = db
    .prepare(
      `
    SELECT coalesce(sum(r.qty),0) returnedUnits,
      coalesce(sum(r.qty*o.unitCents),0) returnedCents
    FROM orders o JOIN batch_returns r ON r.orderId=o.id
    WHERE o.createdAt>? AND o.createdAt<=? AND o.status='delivered' AND r.at<=?`,
    )
    .get(start, now, now) as { returnedUnits: number; returnedCents: number };
  const physical = {
    grossCents: totals.cents,
    ...returned,
    netCents: totals.cents - returned.returnedCents,
  };
  const hasScenarios = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='scenario_runs'",
    )
    .get();
  const journeys = hasScenarios
    ? (db
        .prepare(
          `
    SELECT count(*) orders,
           count(r.ticket) tickets,
           count(*) FILTER (WHERE r.ticket IS NOT NULL AND o.status!='delivered') openTickets,
           count(*) FILTER (WHERE c.receivedAt IS NOT NULL) settled,
           coalesce(sum(c.cents) FILTER(WHERE c.receivedAt IS NULL),0) dueCents,
           coalesce(sum(c.cents) FILTER(WHERE c.receivedAt IS NOT NULL),0) paidCents
    FROM scenario_runs r JOIN orders o ON r.orderId=o.id
    LEFT JOIN scenario_receivables c ON c.orderId=r.orderId
    WHERE o.createdAt>? AND o.createdAt<=? AND o.status!='cancelled'`,
        )
        .get(start, now) as {
        orders: number;
        tickets: number;
        openTickets: number;
        settled: number;
        dueCents: number;
        paidCents: number;
      })
    : undefined;
  return {
    days,
    journeys: journeys?.orders ? journeys : undefined,
    physical,
    now,
    start,
    totals,
    stages,
    timeline,
    fiscal,
    products,
    feeds,
  };
}
