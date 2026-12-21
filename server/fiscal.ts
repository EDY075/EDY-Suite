import type { DatabaseSync } from "node:sqlite";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { z } from "zod";
import { Problem, money, orderNo, type Actor } from "../shared.ts";

type Line = { sku: string; qty: number; unitCents: number; cents: number };
type Invoice = {
  accessKey: string;
  number: string;
  series: string;
  issuer: string;
  taxId: string;
  issued: string;
  cents: number;
  lines: Line[];
  subtotal: number | null;
};
type Status = "pending" | "divergent" | "escalated" | "checked";
type Stored = Omit<Invoice, "lines"> & {
  id: number;
  lines: string;
  issues: string;
  status: Status;
  version: number;
  orderId: number | null;
};
const text = z.string().trim().min(1).max(160);
const id = z.number().int().positive();
const xmlInput = z.strictObject({
  xml: z.string().min(1),
  orderId: id.nullable().default(null),
});
const decimal = z
  .string()
  .regex(/^\d{1,10}(?:\.\d{1,2}0{0,8})?$/)
  .transform((s) => {
    const [n, c = ""] = s.split(".");
    return Number(n) * 100 + Number(c.slice(0, 2).padEnd(2, "0"));
  });
const item = z.object({
  prod: z.object({
    cProd: text,
    qCom: z
      .string()
      .regex(/^[0-9]{1,8}(?:\.0{1,4})?$/)
      .transform(Number)
      .pipe(id),
    vUnCom: decimal,
    vProd: decimal,
  }),
});
const info = z.object({
  "@_Id": z.string().regex(/^NFe[0-9]{44}$/),
  ide: z.object({
    mod: z.literal("55"),
    serie: z.string().regex(/^\d{1,3}$/),
    nNF: z.string().regex(/^\d{1,9}$/),
    dhEmi: z.iso.datetime({ offset: true }),
  }),
  emit: z.object({ CNPJ: z.string().regex(/^\d{14}$/), xNome: text }),
  det: z.union([item, z.array(item).min(1).max(250)]),
  total: z.object({
    ICMSTot: z.object({ vNF: decimal, vProd: decimal.optional() }),
  }),
});
const envelope = z.object({ NFe: z.object({ infNFe: info }) });
const document = z.union([envelope, z.object({ nfeProc: envelope })]);
function parse(raw: string): Invoice {
  if (new TextEncoder().encode(raw).byteLength > 262144)
    throw new Problem(413, "O arquivo excede 256 KiB.");
  const xml = raw.replace(/^\uFEFF/, "").trim();
  if (
    /<!\s*(DOCTYPE|ENTITY)\b|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/i.test(
      xml,
    ) ||
    (xml.match(/</g)?.length || 0) > 16000
  )
    throw new Problem(
      400,
      "O XML contém declarações proibidas ou excede o limite de elementos.",
    );
  try {
    if (XMLValidator.validate(xml) !== true) throw Error();
    const parser = new XMLParser({
      removeNSPrefix: true,
      ignoreAttributes: false,
      ignoreDeclaration: true,
      ignorePiTags: true,
      parseTagValue: false,
      parseAttributeValue: false,
      maxNestedTags: 32,
      onDangerousProperty() {
        throw Error();
      },
    });
    const doc = document.parse(parser.parse(xml));
    const n = ("nfeProc" in doc ? doc.nfeProc : doc).NFe.infNFe;
    const accessKey = n["@_Id"].slice(3),
      { serie: series, nNF: number, dhEmi } = n.ide;
    if (
      accessKey.slice(6, 20) !== n.emit.CNPJ ||
      accessKey.slice(20, 22) !== "55" ||
      accessKey.slice(22, 25) !== series.padStart(3, "0") ||
      accessKey.slice(25, 34) !== number.padStart(9, "0")
    )
      throw new Problem(
        400,
        "Confira o emitente, o modelo, a série e o número na chave da nota.",
      );
    const lines = (Array.isArray(n.det) ? n.det : [n.det]).map(
      ({ prod: p }) => {
        if (!Number.isSafeInteger(p.qCom * p.vUnCom)) throw Error();
        return {
          sku: p.cProd,
          qty: p.qCom,
          unitCents: p.vUnCom,
          cents: p.vProd,
        };
      },
    );
    return {
      accessKey,
      number,
      series,
      issuer: n.emit.xNome,
      taxId: n.emit.CNPJ,
      issued: dhEmi.slice(0, 10),
      lines,
      subtotal: n.total.ICMSTot.vProd ?? null,
      cents: n.total.ICMSTot.vNF,
    };
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(
      400,
      "Revise o XML de NF-e modelo 55. Use de 1 a 250 itens, unidades inteiras e valores em centavos.",
    );
  }
}
function verify(
  db: DatabaseSync,
  d: Invoice,
  orderId: number | null,
  noteId = 0,
) {
  const issues: string[] = [];
  const total = d.lines.reduce((s, l, i) => {
    if (l.qty * l.unitCents !== l.cents)
      issues.push(
        "Item " + (i + 1) + " com subtotal diferente da quantidade × preço.",
      );
    return s + l.cents;
  }, 0);
  if (d.subtotal !== null && total !== d.subtotal)
    issues.push("A soma dos itens difere do subtotal de produtos.");
  if (total !== d.cents)
    issues.push(
      "Itens somam " +
        money(total) +
        ". Revise frete, impostos e descontos no documento original.",
    );
  if (orderId !== null) {
    const order = db
      .prepare(
        "SELECT o.*,p.sku FROM orders o JOIN products p ON o.productId=p.id WHERE o.id=?",
      )
      .get(orderId);
    if (!order) throw new Problem(404, "Pedido não encontrado.");
    if (order.status === "cancelled") issues.push("O pedido foi cancelado.");
    if (d.lines.some((l) => l.sku !== order.sku))
      issues.push("O código do produto difere de " + order.sku + ".");
    if (d.lines.some((l) => l.unitCents !== order.unitCents))
      issues.push(
        "O preço unitário do pedido é " + money(Number(order.unitCents)) + ".",
      );
    if (d.lines.reduce((s, l) => s + l.qty, 0) !== order.qty)
      issues.push("O pedido prevê " + order.qty + " unidades.");
    if (d.cents !== Number(order.qty) * Number(order.unitCents))
      issues.push("O total da nota difere de " + orderNo(orderId) + ".");
    if (
      db
        .prepare(
          "SELECT id FROM fiscal_notes WHERE orderId=? AND id<>? AND status='checked'",
        )
        .get(orderId, noteId)
    )
      issues.push("Já existe uma nota conferida para este pedido.");
  }
  return issues;
}
export function init(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS fiscal_notes(
 id INTEGER PRIMARY KEY,accessKey TEXT NOT NULL UNIQUE,number TEXT NOT NULL,series TEXT NOT NULL,issuer TEXT NOT NULL,taxId TEXT NOT NULL,issued TEXT NOT NULL,
 cents INTEGER NOT NULL,subtotal INTEGER,lines TEXT NOT NULL,issues TEXT NOT NULL,orderId INTEGER REFERENCES orders(id),status TEXT NOT NULL CHECK(status IN ('pending','divergent','escalated','checked')),
 version INTEGER NOT NULL,createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS fiscal_checked_order ON fiscal_notes(orderId) WHERE status='checked';
 CREATE INDEX IF NOT EXISTS fiscal_status ON fiscal_notes(status,updatedAt DESC);
 CREATE TABLE IF NOT EXISTS fiscal_events(noteId INTEGER NOT NULL REFERENCES fiscal_notes(id),version INTEGER NOT NULL,actorId TEXT NOT NULL,name TEXT NOT NULL,at INTEGER NOT NULL,status TEXT NOT NULL,reason TEXT NOT NULL,orderId INTEGER,issues TEXT NOT NULL,PRIMARY KEY(noteId,version));`);
}
function record(
  db: DatabaseSync,
  actor: Actor,
  noteId: number,
  reason: string,
) {
  db.prepare(
    "INSERT INTO fiscal_events SELECT id,version,?,?,updatedAt,status,?,orderId,issues FROM fiscal_notes WHERE id=?",
  ).run(actor.id, actor.name, reason, noteId);
}
function get(db: DatabaseSync, noteId: number) {
  const row = db
    .prepare("SELECT * FROM fiscal_notes WHERE id=?")
    .get(noteId) as Stored | undefined;
  if (!row) throw new Problem(404, "Nota não encontrada.");
  return {
    ...row,
    lines: JSON.parse(row.lines) as Line[],
    issues: JSON.parse(row.issues) as string[],
  };
}
function detail(db: DatabaseSync, noteId: number) {
  const n = get(db, noteId);
  return {
    ...n,
    events: db
      .prepare(
        "SELECT version,name,at,status,reason,orderId FROM fiscal_events WHERE noteId=? ORDER BY version DESC",
      )
      .all(noteId),
  };
}
function insert(
  db: DatabaseSync,
  a: Actor,
  d: Invoice,
  orderId: number | null,
  at = Date.now(),
) {
  const issues = verify(db, d, orderId);
  const row = db
    .prepare(
      "INSERT INTO fiscal_notes(accessKey,number,series,issuer,taxId,issued,cents,subtotal,lines,issues,orderId,status,version,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)",
    )
    .run(
      d.accessKey,
      d.number,
      d.series,
      d.issuer,
      d.taxId,
      d.issued,
      d.cents,
      d.subtotal,
      JSON.stringify(d.lines),
      JSON.stringify(issues),
      orderId,
      issues.length ? "divergent" : "pending",
      at,
      at,
    );
  const noteId = Number(row.lastInsertRowid);
  record(db, a, noteId, "Documento importado.");
  return detail(db, noteId);
}
export function seed(db: DatabaseSync) {
  const actor: Actor = { id: "demo", role: "fiscal", name: "Ana Lima" };
  const names = [
    "Centro de Distribuição",
    "Papéis do Vale",
    "Têxtil Horizonte",
    "Metal Modelo",
    "Embalagens Norte",
    "Sul Comercial",
  ];
  const orders = db
    .prepare(
      "SELECT o.*,p.sku FROM orders o JOIN products p ON p.id=o.productId WHERE o.id BETWEEN 5 AND 10 ORDER BY o.id",
    )
    .all();
  orders.forEach((row, i) => {
    const number = String(4100 + i),
      accessKey =
        "3526120000000000000055001" + number.padStart(9, "0") + "1123456780";
    if (
      db.prepare("SELECT id FROM fiscal_notes WHERE accessKey=?").get(accessKey)
    )
      return;
    const qty = Number(row.qty) + (i === 2 || i === 5 ? 1 : 0),
      unitCents = Number(row.unitCents),
      cents = qty * unitCents;
    const d = insert(
      db,
      actor,
      {
        number,
        series: "1",
        issuer: names[i],
        taxId: "00000000000000",
        issued: "2026-12-10",
        accessKey,
        cents,
        subtotal: cents,
        lines: [{ sku: String(row.sku), qty, unitCents, cents }],
      },
      Number(row.id),
      Date.now() - (7 - i) * 3600000,
    );
    if (i === 0 || i === 1 || i === 5) {
      db.prepare(
        "UPDATE fiscal_notes SET version=2,status=?,updatedAt=updatedAt+60000 WHERE id=?",
      ).run(i === 5 ? "escalated" : "checked", d.id);
      record(
        db,
        actor,
        d.id,
        i === 5
          ? "Revisar quantidade com o comercial."
          : "Itens e valores conferidos.",
      );
    }
  });
}
const states = z.enum(["checked", "pending", "escalated", "divergent"]);
export function read(
  db: DatabaseSync,
  _a: Actor,
  route: string,
  query: Record<string, string>,
) {
  if (route === "detail")
    return detail(db, z.coerce.number().int().positive().parse(query.id));
  if (route !== "list") throw new Problem(404, "Consulta não encontrada.");
  const { status, q, offset } = z
    .strictObject({
      status: states.optional(),
      q: z.string().trim().max(100).default(""),
      offset: z.coerce.number().int().min(0).max(10000000).default(0),
    })
    .parse(query);
  const where =
    " WHERE (? IS NULL OR status=?) AND instr(lower(issuer||' '||accessKey||' '||number||' '||CASE WHEN orderId IS NULL THEN '' ELSE printf('PV-%05d',orderId) END),lower(?))>0";
  const args = [status ?? null, status ?? null, q];
  const items = db
    .prepare(
      "SELECT id,number,series,issuer,issued,orderId,status,cents,version FROM fiscal_notes" +
        where +
        " ORDER BY updatedAt DESC,id DESC LIMIT 15 OFFSET ?",
    )
    .all(...args, offset);
  const count = db
    .prepare("SELECT count(*) AS n FROM fiscal_notes" + where)
    .get(...args);
  const totals = db
    .prepare(
      "SELECT count(*) AS allCount,count(*) FILTER(WHERE status='pending') AS pending,count(*) FILTER(WHERE status IN ('divergent','escalated')) AS alerts,count(*) FILTER(WHERE status='checked') AS checked FROM fiscal_notes",
    )
    .get();
  return { items, total: count?.n, totals };
}
export function write(
  db: DatabaseSync,
  a: Actor,
  route: string,
  body: unknown,
) {
  if (a.role !== "admin" && a.role !== "fiscal")
    throw new Problem(403, "Acesso de conferência necessário.");
  if (route === "import" || route === "preview") {
    const { xml, orderId } = xmlInput.parse(body);
    const d = parse(xml);
    const found = db
      .prepare("SELECT id FROM fiscal_notes WHERE accessKey=?")
      .get(d.accessKey);
    if (found)
      throw new Problem(
        409,
        "Esta chave já consta no registro " + found.id + ".",
      );
    if (route === "preview")
      return { ...d, orderId, issues: verify(db, d, orderId) };
    return insert(db, a, d, orderId);
  }
  if (route !== "review") throw new Problem(404, "Operação não encontrada.");
  const input = z
    .strictObject({
      id,
      version: id,
      action: z.enum(["check", "escalate", "link"]),
      reason: z.string().trim().max(500).default(""),
      orderId: id.optional(),
    })
    .parse(body);
  const n = get(db, input.id);
  if (n.version !== input.version || n.status === "checked")
    throw new Problem(409, "A nota mudou ou foi encerrada. Reabra o registro.");
  const orderId = input.action === "link" ? id.parse(input.orderId) : n.orderId;
  const issues = verify(db, n, orderId, n.id);
  let status: Status = issues.length ? "divergent" : "pending";
  if (input.action === "check") {
    if (issues.length)
      throw new Problem(
        409,
        "Há divergências. Reavalie o vínculo ou encaminhe para revisão.",
      );
    if (orderId === null && !input.reason)
      throw new Problem(400, "Justifique a conferência sem pedido.");
    status = "checked";
  } else if (input.action === "escalate") {
    if (!input.reason) throw new Problem(400, "Descreva o motivo da revisão.");
    status = "escalated";
  }
  const result = db
    .prepare(
      "UPDATE fiscal_notes SET status=?,issues=?,orderId=?,updatedAt=?,version=version+1 WHERE id=? AND version=?",
    )
    .run(status, JSON.stringify(issues), orderId, Date.now(), n.id, n.version);
  if (!result.changes) throw new Problem(409, "Versão desatualizada.");
  record(
    db,
    a,
    n.id,
    input.reason ||
      (input.action === "link"
        ? "Pedido vinculado."
        : "Conferência registrada."),
  );
  return detail(db, n.id);
}
