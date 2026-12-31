import type { DatabaseSync as DB } from "node:sqlite";
import { get as labOrder } from "./lab.ts";
import { z } from "zod";
import { Problem, orderNo, type Actor } from "../shared.ts";

const id = z.number().int().positive(),
  code = z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{1,8}$/);
const ref = z.strictObject({ id, version: id });
const purchase = z.strictObject({
  supplier: z.string().trim().min(3).max(90),
  center: code,
  cents: id.max(999999999),
  company: code,
  branch: code,
});
const decision = ref.extend({ reason: z.string().trim().max(160).default("") });
const packet = z.strictObject({
  version: z.literal(1),
  company: code,
  branch: code,
  key: z.string().regex(/^[A-Za-z0-9:._-]{1,96}$/),
  kind: z.enum(["purchase", "sale"]),
  cents: id,
});
export type Packet = z.infer<typeof packet>;
export type Purchase = z.infer<typeof purchase> & {
  id: number;
  version: number;
  state: "manager" | "finance" | "approved" | "rejected";
  owner: string;
  manager: string | null;
  due: number;
};
type Envelope = {
  id: number;
  version: number;
  state: "queued" | "offline" | "unknown" | "confirmed";
  attempts: number;
  payload: string;
  receipt: string | null;
  at: number;
};
type Event = { subject: string; at: number; actor: string; detail: string };
export function init(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS flow_requests(id INTEGER PRIMARY KEY,version INTEGER NOT NULL DEFAULT 1,company TEXT NOT NULL,branch TEXT NOT NULL,supplier TEXT NOT NULL,center TEXT NOT NULL,cents INTEGER NOT NULL CHECK(cents>0),owner TEXT NOT NULL,manager TEXT,state TEXT NOT NULL CHECK(state IN ('manager','finance','approved','rejected')),due INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS exchange_queue(id INTEGER PRIMARY KEY,company TEXT NOT NULL,branch TEXT NOT NULL,ref TEXT NOT NULL,payload TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,state TEXT NOT NULL DEFAULT 'queued',attempts INTEGER NOT NULL DEFAULT 0,at INTEGER NOT NULL,UNIQUE(company,branch,ref));
 CREATE TABLE IF NOT EXISTS exchange_destination(message INTEGER PRIMARY KEY REFERENCES exchange_queue(id),receipt TEXT UNIQUE NOT NULL,at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS exchange_events(id INTEGER PRIMARY KEY,subject TEXT NOT NULL,at INTEGER NOT NULL,actor TEXT NOT NULL,detail TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS flow_pending ON flow_requests(state,due);
 CREATE INDEX IF NOT EXISTS exchange_state ON exchange_queue(state,at);`);
}
export function seed(_db: DB) {}
function audit(db: DB, a: Actor, subject: string, detail: string) {
  db.prepare(
    "INSERT INTO exchange_events(subject,at,actor,detail) VALUES(?,?,?,?)",
  ).run(subject, Date.now(), a.id, detail);
}
export const sc = (n: number) => "SC-" + String(n).padStart(4, "0");
const conflict = () =>
  new Problem(409, "O documento mudou. Atualize a lista antes de decidir.");
function guard(ok: boolean) {
  if (!ok)
    throw new Problem(403, "Esta etapa exige outro responsável autorizado.");
}
function enqueue(db: DB, a: Actor, raw: Packet) {
  const p = packet.parse(raw),
    s = JSON.stringify(p);
  const row = db
    .prepare(
      "INSERT INTO exchange_queue(company,branch,ref,payload,at) VALUES(?,?,?,?,?) ON CONFLICT(company,branch,ref) DO NOTHING RETURNING id",
    )
    .get(p.company, p.branch, p.key, s, Date.now());
  if (row) audit(db, a, p.key, "Mensagem registrada na fila EAI");
  const prev = db
    .prepare(
      "SELECT id,payload FROM exchange_queue WHERE company=? AND branch=? AND ref=?",
    )
    .get(p.company, p.branch, p.key)!;
  if (prev.payload !== s) throw conflict();
  return { id: Number(prev.id), duplicate: !row };
}
export function read(
  db: DB,
  a: Actor,
  route: string,
  query: Record<string, string>,
) {
  if (route !== "board") throw new Problem(404, "Consulta desconhecida.");
  const { page, queue } = z
    .strictObject({
      queue: z.enum(["all", "pending", "recovery"]).default("all"),
      page: z.coerce.number().int().min(0).max(1000000).default(0),
    })
    .parse(query);
  const skip = page * 15;
  guard(["admin", "lab", "sales", "manager", "finance"].includes(a.role));
  const dispatch = a.role === "lab" || a.role === "admin";
  const requests =
    a.role === "lab"
      ? []
      : a.role === "sales"
        ? (db
            .prepare(
              "SELECT * FROM flow_requests WHERE owner=? ORDER BY id DESC LIMIT 16 OFFSET ?",
            )
            .all(a.id, skip) as Purchase[])
        : (db
            .prepare(
              "SELECT * FROM flow_requests ORDER BY id DESC LIMIT 16 OFFSET ?",
            )
            .all(skip) as Purchase[]);
  const hasScenario = !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='scenario_runs'",
    )
    .get();
  const receipts = !dispatch
    ? []
    : (db
        .prepare(
          `SELECT r.id,r.company,r.branch,r.orderId,json_extract(r.original,'$.totalCentavos') cents FROM lab_receipts r JOIN orders o ON o.id=r.orderId
 WHERE o.status<>'cancelled' ${hasScenario ? "AND NOT EXISTS(SELECT 1 FROM scenario_runs s WHERE s.orderId=r.orderId)" : ""} AND NOT EXISTS(SELECT 1 FROM exchange_queue q WHERE q.company=r.company AND q.branch=r.branch AND q.ref=printf('PV-%05d',r.orderId)) ORDER BY r.id DESC LIMIT 16 OFFSET ?`,
        )
        .all(skip) as {
        id: number;
        company: string;
        branch: string;
        orderId: number;
        cents: number;
      }[]);
  const queueFilter = {
    all: "",
    pending: "WHERE q.state <> 'confirmed'",
    recovery: "WHERE q.state IN ('offline','unknown')",
  }[queue];
  const rows = !dispatch
    ? []
    : (db
        .prepare(
          `SELECT q.*,d.receipt FROM exchange_queue q
           LEFT JOIN exchange_destination d ON d.message=q.id
           ${queueFilter} ORDER BY q.id DESC LIMIT 16 OFFSET ?`,
        )
        .all(skip) as Envelope[]);
  const events =
    a.role !== "admin"
      ? []
      : (db
          .prepare(
            "SELECT subject,at,actor,detail FROM exchange_events ORDER BY id DESC LIMIT 16 OFFSET ?",
          )
          .all(skip) as Event[]);
  const demo =
    db.prepare("SELECT value FROM settings WHERE key='profile'").get()
      ?.value === "demo";
  return {
    demo,
    requests: requests.slice(0, 15),
    receipts: receipts.slice(0, 15),
    queue: rows.slice(0, 15).map(({ payload, ...r }) => ({
      ...r,
      packet: packet.parse(JSON.parse(payload)),
    })),
    events: events.slice(0, 15),
    more: [
      requests.length > 15,
      rows.length > 15 || receipts.length > 15,
      events.length > 15,
    ],
  };
}
export type Board = ReturnType<typeof read>;
export function write(db: DB, a: Actor, route: string, data: unknown) {
  const admin = a.role === "admin";
  if (route === "request") {
    guard(admin || a.role === "sales");
    const p = purchase.parse(data);
    const n = Number(
      db
        .prepare(
          "INSERT INTO flow_requests(company,branch,supplier,center,cents,owner,state,due) VALUES(?,?,?,?,?,?,'manager',?)",
        )
        .run(
          p.company,
          p.branch,
          p.supplier,
          p.center,
          p.cents,
          a.id,
          Date.now() + 86400000,
        ).lastInsertRowid,
    );
    audit(db, a, sc(n), "Enviada para gestão");
    return { id: n, version: 1 };
  }
  if (route === "approve" || route === "reject") {
    guard(admin || a.role === "manager" || a.role === "finance");
    const d = decision.parse(data);
    const row = db
      .prepare("SELECT * FROM flow_requests WHERE id=? AND version=?")
      .get(d.id, d.version) as Purchase | undefined;
    if (!row || !["manager", "finance"].includes(row.state)) throw conflict();
    const demo =
      db.prepare("SELECT value FROM settings WHERE key='profile'").get()
        ?.value === "demo";
    guard(
      (admin || a.role === row.state) &&
        (demo || (a.id !== row.owner && a.id !== row.manager)),
    );
    if (route === "reject" && d.reason.length < 4)
      throw new Problem(400, "Registre um motivo para a recusa.");
    const state =
      route === "reject"
        ? "rejected"
        : row.state === "manager" && row.cents > 500000
          ? "finance"
          : "approved";
    db.prepare(
      "UPDATE flow_requests SET version=version+1,state=?,manager=coalesce(manager,?),due=? WHERE id=?",
    ).run(state, a.id, Date.now() + 86400000, d.id);
    const key = sc(d.id);
    audit(
      db,
      a,
      key,
      (row.state === "manager" ? "Gestão" : "Financeiro") +
        (state === "rejected"
          ? " recusou · " + d.reason
          : state === "finance"
            ? " aprovou · aguarda financeiro"
            : " aprovou · compra liberada"),
    );
    if (state === "approved")
      enqueue(db, a, {
        version: 1,
        company: row.company,
        branch: row.branch,
        key,
        kind: "purchase",
        cents: row.cents,
      });
    return { id: d.id, state, version: d.version + 1 };
  }
  guard(admin || a.role === "lab");
  if (route === "submit") {
    const d = z.strictObject({ id }).parse(data);
    const row = db
      .prepare(
        "SELECT r.* FROM lab_receipts r JOIN orders o ON o.id=r.orderId WHERE r.id=? AND o.status<>'cancelled'",
      )
      .get(d.id);
    if (!row)
      throw new Problem(409, "O recibo não está disponível para envio.");
    const current = labOrder(db, {
      company: String(row.company),
      branch: String(row.branch),
      id: Number(row.orderId),
    });
    if (current.issues.length)
      throw new Problem(
        409,
        "Confira a divergência do recibo no Protheus Lab.",
      );
    if (
      db.prepare("SELECT 1 FROM scenario_runs WHERE orderId=?").get(row.orderId)
    )
      throw new Problem(
        409,
        "O envio deste pedido pertence ao percurso do Ecossistema.",
      );
    db.prepare("INSERT OR IGNORE INTO eai_sales(orderId) VALUES(?)").run(
      row.orderId,
    );
    return enqueue(db, a, {
      version: 1,
      company: String(row.company),
      branch: String(row.branch),
      key: orderNo(Number(row.orderId)),
      kind: "sale",
      cents: JSON.parse(String(row.original)).totalCentavos,
    });
  }
  if (route !== "deliver") throw new Problem(404, "Operação desconhecida.");
  const d = ref
    .extend({ mode: z.enum(["normal", "offline", "lost"]) })
    .parse(data);
  const row = db
    .prepare("SELECT * FROM exchange_queue WHERE id=? AND version=?")
    .get(d.id, d.version) as Envelope | undefined;
  if (!row) throw conflict();
  if (row.state === "confirmed")
    return { id: d.id, state: row.state, version: row.version };
  const p = packet.parse(JSON.parse(row.payload));
  const state =
    d.mode === "offline"
      ? "offline"
      : d.mode === "lost"
        ? "unknown"
        : "confirmed";
  if (state !== "offline") {
    db.prepare(
      "INSERT INTO exchange_destination(message,receipt,at) VALUES(?,?,?) ON CONFLICT(message) DO NOTHING",
    ).run(d.id, "SIM-ERP-" + String(d.id).padStart(6, "0"), Date.now());
  }
  db.prepare(
    "UPDATE exchange_queue SET version=version+1,state=?,attempts=attempts+1,at=? WHERE id=?",
  ).run(state, Date.now(), d.id);
  audit(
    db,
    a,
    p.key,
    state === "offline"
      ? "Destino indisponível · mensagem preservada"
      : state === "unknown"
        ? "Sem confirmação · consulte antes de reenviar"
        : "Recibo confirmado · um lançamento no destino",
  );
  return { id: d.id, state, version: d.version + 1 };
}
