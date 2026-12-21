import type { DatabaseSync as DB } from "node:sqlite";
import { z } from "zod";
import { Problem, type Actor } from "../shared.ts";
import { parse, write as warehouse } from "./wms.ts";

const parts = {
  CPU: "Placa lógica",
  CELL: "Célula de bateria",
  LENS: "Módulo óptico",
};
const recipe = {
  "COL-100": { CPU: 1, CELL: 2, LENS: 1 },
  "LEI-200": { CPU: 1, CELL: 1, LENS: 1 },
} as const;
const stations = { A: 6, B: 8 } as const;
type Material = keyof typeof parts;
type Center = keyof typeof stations;
type Sku = keyof typeof recipe;
const sku = z.enum(["COL-100", "LEI-200"]);
const center = z.enum(["A", "B"]);
const quantity = z.number().int().min(1).max(1000);
const id = z.number().int().positive();
const version = z.strictObject({ id, version: id });
const text = z
  .string()
  .trim()
  .min(3)
  .max(140)
  .refine((s) => !/[\x00-\x1f]/.test(s));
const down = z.strictObject({ center, version: id, note: text });
const limit = 40;
type Status =
  | "planned"
  | "reserved"
  | "running"
  | "stopped"
  | "quality"
  | "approved"
  | "rejected"
  | "released"
  | "cancelled";
export type Operation = {
  id: number;
  sku: Sku;
  center: Center;
  qty: number;
  version: number;
  state: Status;
  approved: number | null;
  minutes: number;
  created: number;
};
type Allocation = {
  material: Material;
  lot: string;
  qty: number;
  name: string;
};
type Entry = { at: number; action: string; actor: string; note: string };
type Item = { sku: Sku; name: string; stock: number; reserved: number };
type WorkCenter = {
  center: Center;
  cycles: number;
  version: number;
  minutes: number;
  queued: number;
  active: number | null;
  stopped: number;
};
type Stats = {
  delivered: number;
  inspected: number;
  good: number;
  pending: number;
  stops: number;
  lostMs: number;
};
const prefix = (id: number) => "OP-" + String(id).padStart(5, "0");

export function init(db: DB) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ind_centers(
      center TEXT PRIMARY KEY, cycles INTEGER NOT NULL DEFAULT 0 CHECK(cycles>=0),
      version INTEGER NOT NULL DEFAULT 1);
    INSERT OR IGNORE INTO ind_centers(center) VALUES ('A'),('B');
    CREATE TABLE IF NOT EXISTS ind_orders(
      id INTEGER PRIMARY KEY, sku TEXT NOT NULL REFERENCES products(sku), center TEXT NOT NULL REFERENCES ind_centers(center),
      qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 1000), minutes INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('planned','reserved','running','stopped','quality','approved','rejected','released','cancelled')),
      approved INTEGER CHECK(approved BETWEEN 0 AND qty), version INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS ind_active ON ind_orders(center) WHERE state IN ('running','stopped');
    CREATE INDEX IF NOT EXISTS ind_status ON ind_orders(state,center);
    CREATE TABLE IF NOT EXISTS ind_lots(
      id INTEGER PRIMARY KEY, material TEXT NOT NULL, lot TEXT NOT NULL UNIQUE, received INTEGER NOT NULL CHECK(received>0),
      stock INTEGER NOT NULL CHECK(stock>=0 AND stock<=received), reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=stock),
      at INTEGER NOT NULL, actor TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ind_material ON ind_lots(material,id);
    CREATE TABLE IF NOT EXISTS ind_allocations(
      op INTEGER NOT NULL REFERENCES ind_orders(id), lotId INTEGER NOT NULL REFERENCES ind_lots(id),
      qty INTEGER NOT NULL CHECK(qty>0), PRIMARY KEY(op,lotId));
    CREATE INDEX IF NOT EXISTS ind_trace ON ind_allocations(lotId,op);
    CREATE TABLE IF NOT EXISTS ind_log(
      id INTEGER PRIMARY KEY, op INTEGER REFERENCES ind_orders(id), center TEXT NOT NULL REFERENCES ind_centers(center),
      action TEXT NOT NULL, actor TEXT NOT NULL, note TEXT NOT NULL, at INTEGER NOT NULL, duration INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS ind_history ON ind_log(op,id);
    CREATE INDEX IF NOT EXISTS ind_downtime ON ind_log(action,op);
  `);
  // As demonstrações anteriores já possuem a abertura do armazém.
  if (
    db
      .prepare("SELECT 1 FROM settings WHERE key='profile' AND value='demo'")
      .get()
  )
    seed(db);
}
export function seed(db: DB) {
  for (const material of Object.keys(parts)) {
    const qty = material === "CELL" ? 48 : 32;
    db.prepare(
      "INSERT OR IGNORE INTO ind_lots(material,lot,received,stock,at,actor) VALUES(?,?,?,?,?,?)",
    ).run(material, "INI-" + material, qty, qty, Date.now(), "Abertura");
  }
}
function requirements(db: DB, sku: Sku, qty: number) {
  return (Object.keys(parts) as Material[]).map((material) => {
    const available = Number(
      db
        .prepare(
          "SELECT COALESCE(SUM(stock-reserved),0) n FROM ind_lots WHERE material=?",
        )
        .get(material)!.n,
    );
    const unit = recipe[sku][material],
      required = unit * qty;
    return {
      material,
      name: parts[material],
      unit,
      required,
      available,
      missing: Math.max(0, required - available),
    };
  });
}
function order(db: DB, id: number) {
  const row = db.prepare("SELECT * FROM ind_orders WHERE id=?").get(id) as
    Operation | undefined;
  if (!row) throw new Problem(404, "Ordem não encontrada.");
  return row;
}
function centers(db: DB) {
  return (
    db
      .prepare(
        `SELECT c.*, COALESCE(SUM(o.minutes),0) queued,
    MAX(CASE WHEN state IN ('running','stopped') THEN o.id END) active,
    MAX(CASE WHEN state='stopped' THEN 1 ELSE 0 END) stopped
    FROM ind_centers c LEFT JOIN ind_orders o ON o.center=c.center
    AND o.state IN ('planned','reserved','running','stopped') GROUP BY c.center ORDER BY c.center`,
      )
      .all() as WorkCenter[]
  ).map((c) => ({ ...c, minutes: stations[c.center], due: c.cycles >= limit }));
}
export function read(
  db: DB,
  actor: Actor,
  route: string,
  raw: Record<string, string>,
) {
  if (!["admin", "wms", "viewer"].includes(actor.role))
    throw new Problem(403, "Consulta restrita.");
  if (route !== "board")
    throw new Problem(404, "Consulta industrial desconhecida.");
  const query = parse(
    z.strictObject({
      sku: sku.default("COL-100"),
      qty: z.coerce.number().pipe(quantity).default(4),
      q: z.string().trim().max(60).default(""),
      offset: z.coerce.number().int().min(0).max(1e7).default(0),
      id: z.coerce.number().pipe(id).optional(),
    }),
    raw,
  );
  const items = db
    .prepare(
      "SELECT sku,name,stock,reserved FROM products WHERE sku IN ('COL-100','LEI-200') ORDER BY sku",
    )
    .all() as Item[];
  const filter = `FROM ind_orders o WHERE instr(printf('OP-%05d LT-%05d ',o.id,o.id)||o.sku,?)>0
    OR EXISTS(SELECT 1 FROM ind_allocations a JOIN ind_lots l ON l.id=a.lotId WHERE a.op=o.id AND instr(l.lot,?)>0)`;
  const q = query.q.toUpperCase();
  const total = Number(db.prepare("SELECT COUNT(*) n " + filter).get(q, q)!.n);
  const orders = db
    .prepare("SELECT o.* " + filter + " ORDER BY o.id DESC LIMIT 8 OFFSET ?")
    .all(q, q, query.offset) as Operation[];
  const selected = query.id ? order(db, query.id) : orders[0];
  const allocations = selected
    ? (
        db
          .prepare(
            `SELECT l.material,l.lot,a.qty FROM ind_allocations a JOIN ind_lots l ON l.id=a.lotId
      WHERE op=? ORDER BY l.id`,
          )
          .all(selected.id) as Allocation[]
      ).map((a) => ({ ...a, name: parts[a.material] }))
    : [];
  const history = selected
    ? (db
        .prepare(
          "SELECT at,actor,action,note FROM ind_log WHERE op=? ORDER BY id DESC LIMIT 50",
        )
        .all(selected.id) as Entry[])
    : [];
  const stats = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN state='released' THEN approved ELSE 0 END),0) delivered,
    COALESCE(SUM(CASE WHEN approved IS NOT NULL THEN qty ELSE 0 END),0) inspected,
    COALESCE(SUM(approved),0) good,COUNT(CASE WHEN state NOT IN ('released','rejected','cancelled') THEN 1 END) pending,
    (SELECT COUNT(*) FROM ind_log WHERE action='stop') stops,
    (SELECT COALESCE(SUM(duration),0) FROM ind_log WHERE action='repair') lostMs FROM ind_orders`,
    )
    .get() as Stats;
  const receipts = (
    db
      .prepare(
        "SELECT material,lot,received,stock-reserved free FROM ind_lots ORDER BY id DESC LIMIT 5",
      )
      .all() as {
      material: Material;
      lot: string;
      received: number;
      free: number;
    }[]
  ).map((row) => ({ ...row, name: parts[row.material] }));
  const service = db
    .prepare(
      "SELECT center,note,at,actor FROM ind_log WHERE id IN (SELECT MAX(id) FROM ind_log WHERE action='service' GROUP BY center)",
    )
    .all() as { center: Center; note: string; at: number; actor: string }[];
  return {
    items,
    stats,
    centers: centers(db),
    limit,
    orders,
    total,
    service,
    receipts,
    requirements: requirements(db, query.sku, query.qty),
    selected: selected ?? null,
    allocations,
    history,
    needs:
      selected?.state === "planned"
        ? requirements(db, selected.sku, selected.qty)
        : [],
  };
}
export type Board = ReturnType<typeof read>;

function reserve(db: DB, op: Operation) {
  const needs = requirements(db, op.sku, op.qty);
  const gap = needs.find((n) => n.missing > 0);
  if (gap)
    throw new Problem(
      409,
      `Material insuficiente. ${gap.name} precisa de mais ${gap.missing} un.`,
    );
  for (const need of needs) {
    const rows = db
      .prepare(
        "SELECT id,stock-reserved free FROM ind_lots WHERE material=? AND stock>reserved ORDER BY id LIMIT ?",
      )
      .all(need.material, need.required) as { id: number; free: number }[];
    let left = need.required;
    for (const row of rows) {
      const n = Math.min(row.free, left);
      if (
        !db
          .prepare(
            "UPDATE ind_lots SET reserved=reserved+? WHERE id=? AND stock-reserved>=?",
          )
          .run(n, row.id, n).changes
      )
        throw new Problem(409, "O saldo do lote mudou.");
      db.prepare("INSERT INTO ind_allocations VALUES(?,?,?)").run(
        op.id,
        row.id,
        n,
      );
      left -= n;
      if (!left) break;
    }
    if (left) throw new Problem(409, "Atualize os saldos dos lotes.");
  }
}
function take(db: DB, op: Operation, consume: boolean) {
  const rows = db
    .prepare("SELECT lotId,qty FROM ind_allocations WHERE op=?")
    .all(op.id) as { lotId: number; qty: number }[];
  if (!rows.length) throw new Problem(409, "Reserva ausente.");
  for (const row of rows) {
    if (
      !db
        .prepare(
          "UPDATE ind_lots SET reserved=reserved-?,stock=stock-? WHERE id=? AND reserved>=?",
        )
        .run(row.qty, consume ? row.qty : 0, row.lotId, row.qty).changes
    )
      throw new Problem(409, "Reserva de material alterada.");
  }
}
export function write(db: DB, actor: Actor, route: string, raw: unknown) {
  if (actor.role !== "admin" && actor.role !== "wms")
    throw new Problem(403, "Produção restrita ao armazém.");
  const at = Date.now();
  function record(
    op: number | null,
    center: Center,
    note: string,
    duration = 0,
  ) {
    return db
      .prepare(
        "INSERT INTO ind_log(op,center,action,actor,note,at,duration) VALUES(?,?,?,?,?,?,?)",
      )
      .run(op, center, route, actor.name, note, at, duration);
  }
  if (route === "receive") {
    const d = parse(
      z.strictObject({
        material: z.enum(["CPU", "CELL", "LENS"]),
        lot: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9][A-Z0-9.-]{1,29}$/),
        qty: quantity,
      }),
      raw,
    );
    const row = db
      .prepare(
        "INSERT INTO ind_lots(material,lot,received,stock,actor,at) VALUES(?,?,?,?,?,?) ON CONFLICT(lot) DO NOTHING",
      )
      .run(d.material, d.lot, d.qty, d.qty, actor.name, at);
    if (!row.changes) throw new Problem(409, "Lote de entrada já registrado.");
    return { id: Number(row.lastInsertRowid), version: 1 };
  }
  if (route === "service") {
    const d = parse(down, raw);
    if (
      !db
        .prepare(
          `UPDATE ind_centers SET cycles=0,version=version+1 WHERE center=? AND version=?
      AND NOT EXISTS(SELECT 1 FROM ind_orders WHERE center=? AND state IN ('running','stopped'))`,
        )
        .run(d.center, d.version, d.center).changes
    )
      throw new Problem(409, "Centro ocupado ou atualizado.");
    const event = record(null, d.center, d.note);
    return { id: Number(event.lastInsertRowid), version: d.version + 1 };
  }
  if (route === "plan") {
    const d = parse(z.strictObject({ sku, qty: quantity, center }), raw);
    if (!db.prepare("SELECT id FROM products WHERE sku=?").get(d.sku))
      throw new Problem(409, "Cadastre o produto no Warehouse.");
    const op = Number(
      db
        .prepare(
          "INSERT INTO ind_orders(sku,center,qty,minutes,state,created) VALUES(?,?,?,?,'planned',?)",
        )
        .run(d.sku, d.center, d.qty, d.qty * stations[d.center], at)
        .lastInsertRowid,
    );
    record(op, d.center, `Ordem aberta para ${d.qty} un. de ${d.sku}.`);
    return { id: op, version: 1 };
  }
  const d = parse(
    ["stop", "repair", "inspect"].includes(route)
      ? z.object(version.shape)
      : version,
    raw,
  );
  const op = order(db, d.id);
  if (op.version !== d.version)
    throw new Problem(409, "A ordem mudou. Confira a etapa atual.");
  function transition(
    from: Status[],
    to: Status,
    note: string,
    approved: number | null = op.approved,
    duration = 0,
  ) {
    if (!from.includes(op.state))
      throw new Problem(409, "Ação indisponível nesta etapa.");
    if (
      !db
        .prepare(
          "UPDATE ind_orders SET state=?,version=version+1,approved=? WHERE id=? AND version=?",
        )
        .run(to, approved, op.id, op.version).changes
    )
      throw new Problem(409, "Versão da ordem desatualizada.");
    record(op.id, op.center, note, duration);
  }
  switch (route) {
    case "reserve":
      transition(["planned"], "reserved", "Componentes reservados por lote.");
      reserve(db, op);
      break;
    case "cancel":
      transition(
        ["planned", "reserved"],
        "cancelled",
        "Ordem cancelada antes da montagem.",
      );
      if (op.state === "reserved") take(db, op, false);
      break;
    case "start": {
      const c = centers(db).find((c) => c.center === op.center)!;
      if (c.active || c.due)
        throw new Problem(
          409,
          c.active
            ? "Centro ocupado por " + prefix(c.active) + "."
            : "Realize a manutenção preventiva.",
        );
      transition(
        ["reserved"],
        "running",
        "Montagem iniciada e materiais consumidos.",
      );
      take(db, op, true);
      break;
    }
    case "stop":
      transition(
        ["running"],
        "stopped",
        "Parada registrada. " +
          parse(version.extend({ reason: text }), raw).reason,
      );
      break;
    case "repair": {
      const from = db
        .prepare(
          "SELECT at FROM ind_log WHERE op=? AND action='stop' ORDER BY id DESC LIMIT 1",
        )
        .get(op.id);
      transition(
        ["stopped"],
        "running",
        "Montagem retomada. " + parse(version.extend({ note: text }), raw).note,
        null,
        Math.max(0, at - Number(from?.at ?? at)),
      );
      break;
    }
    case "finish":
      transition(["running"], "quality", "Lote enviado à inspeção.");
      db.prepare(
        "UPDATE ind_centers SET cycles=cycles+?,version=version+1 WHERE center=?",
      ).run(op.qty, op.center);
      break;
    case "inspect": {
      const { approved } = parse(
        version.extend({ approved: z.number().int().nonnegative() }),
        raw,
      );
      if (approved > op.qty)
        throw new Problem(400, "Aprovação acima da produção.");
      transition(
        ["quality"],
        approved ? "approved" : "rejected",
        `Inspeção concluída. ${approved} aprovadas e ${op.qty - approved} rejeitadas.`,
        approved,
      );
      break;
    }
    case "release": {
      const note =
        "LT-" + String(op.id).padStart(5, "0") + " · " + prefix(op.id);
      transition(
        ["approved"],
        "released",
        `Entrada de ${op.approved} un. no Warehouse. ${note}`,
      );
      const product = db
        .prepare("SELECT id,version FROM products WHERE sku=?")
        .get(op.sku);
      if (!product) throw new Problem(409, "Produto ausente no armazém.");
      warehouse(db, actor, "receive", { ...product, qty: op.approved, note });
      break;
    }
    default:
      throw new Problem(404, "Ação industrial desconhecida.");
  }
  return { id: op.id, version: op.version + 1 };
}
