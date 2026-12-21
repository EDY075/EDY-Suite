import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  allowed,
  Problem,
  areaName,
  orderNo,
  areas,
  stageName,
  money,
  type Order,
  type Actor,
  type Area,
} from "../shared.ts";
import { assistantGroups } from "./batches.ts";
import { totals as operatingTotals } from "./ops.ts";
import type { localRouter } from "./router.ts";
const fold = (v: unknown) =>
  String(v).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function init(db: DatabaseSync) {
  db.function("fold", { deterministic: true }, fold);
  db.exec(`CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,title TEXT NOT NULL,area TEXT NOT NULL,source TEXT UNIQUE,owner TEXT NOT NULL,created INTEGER NOT NULL,done INTEGER,version INTEGER DEFAULT 1);
CREATE INDEX IF NOT EXISTS task_queue ON tasks(area,done,id);
CREATE TRIGGER IF NOT EXISTS monitor_delivery AFTER INSERT ON tms_events WHEN NEW.kind='incident'
BEGIN INSERT INTO tasks(title,area,source,owner,created) VALUES('Verificar ocorrência do '||printf('PV-%05d',NEW.orderId),'tms','Rastreio #'||NEW.id,'Logística',NEW.at); END;
CREATE TRIGGER IF NOT EXISTS monitor_note AFTER INSERT ON fiscal_notes WHEN NEW.status='divergent'
BEGIN INSERT INTO tasks(title,area,source,owner,created) VALUES('Conferir divergência da NF-e '||NEW.number,'fiscal','Fiscal #'||NEW.id,'Fiscal',NEW.createdAt); END;
CREATE TRIGGER IF NOT EXISTS monitor_note_link AFTER UPDATE OF status ON fiscal_notes WHEN NEW.status='divergent' AND OLD.status!='divergent'
BEGIN INSERT OR IGNORE INTO tasks(title,area,source,owner,created) VALUES('Conferir divergência da NF-e '||NEW.number,'fiscal','Fiscal #'||NEW.id,'Fiscal',NEW.updatedAt); END;`);
}
const eligible = (r: Actor["role"]) => areas.filter((a) => allowed(r, a));
const taskScope = (role: Actor["role"]) =>
  eligible(role).filter(
    (area) => area !== "cases" && (area !== "hub" || role === "admin"),
  );
export function overview(
  db: DatabaseSync,
  a: Actor,
  q: Record<string, string>,
) {
  const scope = eligible(a.role);
  const tasks = db
    .prepare(
      "SELECT * FROM tasks WHERE area IN (SELECT value FROM json_each(?)) AND (done IS NOT NULL)=? ORDER BY id DESC LIMIT 100",
    )
    .all(JSON.stringify(taskScope(a.role)), q.done === "1" ? 1 : 0);
  const stats = db
    .prepare(
      `SELECT count(*) FILTER (WHERE status='confirmed') waiting,count(*) FILTER (WHERE status IN ('picked','reserved')) preparing,count(*) FILTER (WHERE status='shipped') transit,count(*) FILTER (WHERE status='delivered') delivered FROM orders`,
    )
    .get();
  const id = z.coerce
    .number()
    .int()
    .nonnegative()
    .parse(q.id || 0);
  const list = db
    .prepare(
      "SELECT id,customer FROM orders WHERE id=? OR id IN (SELECT id FROM orders ORDER BY id DESC LIMIT 120) ORDER BY id DESC",
    )
    .all(id);
  const order = db
    .prepare(
      `SELECT o.id,o.customer,o.city,o.qty,o.status,o.updatedAt,p.sku,p.name FROM orders o JOIN products p ON o.productId=p.id WHERE o.id=? OR ?=0 ORDER BY o.id DESC LIMIT 1`,
    )
    .get(id, id);
  if (id && !order) throw new Problem(404, "Pedido não encontrado.");
  const details = order
    ? {
        fiscal: scope.includes("fiscal")
          ? db
              .prepare(
                "SELECT number,status FROM fiscal_notes WHERE orderId=? ORDER BY id DESC LIMIT 1",
              )
              .get(order.id)
          : undefined,
        lab: scope.includes("lab")
          ? db
              .prepare(
                "SELECT id FROM lab_receipts WHERE orderId=? ORDER BY id DESC LIMIT 1",
              )
              .get(order.id)
          : undefined,
        transport: scope.includes("tms")
          ? db
              .prepare("SELECT tracking FROM tms_shipments WHERE orderId=?")
              .get(order.id)
          : undefined,
      }
    : {};
  const records =
    a.role === "admin"
      ? db.prepare("SELECT * FROM audit ORDER BY id DESC LIMIT 8").all()
      : [];
  const scenario =
    a.role === "admin" && order
      ? db
          .prepare("SELECT id,next FROM scenario_runs WHERE orderId=?")
          .get(order.id)
      : undefined;
  return { tasks, stats, list, order, ...details, records, scenario };
}
export function write(
  db: DatabaseSync,
  a: Actor,
  route: string,
  body: unknown,
) {
  if (a.role === "viewer") throw new Problem(403, "Perfil de consulta.");
  if (route === "task") {
    const { title, area } = z
      .strictObject({
        title: z.string().trim().min(4).max(150),
        area: z.enum(areas),
      })
      .parse(body);
    if (!taskScope(a.role).includes(area))
      throw new Problem(403, "Área restrita.");
    return {
      id: Number(
        db
          .prepare(
            "INSERT INTO tasks(title,area,owner,created) VALUES(?,?,?,?)",
          )
          .run(title, area, a.name, Date.now()).lastInsertRowid,
      ),
    };
  }
  if (route === "finish") {
    const { id, version } = z
      .strictObject({
        id: z.number().int().positive(),
        version: z.number().int().positive(),
      })
      .parse(body);
    if (
      !db
        .prepare(
          "UPDATE tasks SET done=?,version=version+1 WHERE id=? AND version=? AND done IS NULL AND area IN (SELECT value FROM json_each(?))",
        )
        .run(Date.now(), id, version, JSON.stringify(taskScope(a.role))).changes
    )
      throw new Problem(409, "Tarefa indisponível. Atualize a fila.");
    return { id };
  }
  throw new Problem(404, "Operação desconhecida.");
}
export type Service = { name: string; port: number; info: string; ok: boolean };
const loop = (port: number, path: string) =>
  "http://127.0.0.1:" + port + "/api/" + path;
async function check(name: string, port: number): Promise<Service> {
  const fallback = { name, port, ok: false, info: "Indisponível" };
  try {
    const signal = AbortSignal.timeout(1100);
    const get = async (path: string) =>
      (await fetch(loop(port, path), { signal, redirect: "error" })).json();
    if (!(await get("session")).demo) return fallback;
    const s = await get("summary");
    const info =
      name === "Connect"
        ? z.number().parse(s.counts.success) + " execuções com sucesso"
        : z.number().parse(s.overdue) + " solicitações em atraso";
    return { name, port, ok: true, info };
  } catch {
    return fallback;
  }
}
export function services() {
  return Promise.all([check("Connect", 3390), check("Flow", 3400)]);
}
export async function dispatch(db: DatabaseSync, id: number, port: number) {
  const row = db.prepare("SELECT * FROM sales_outbox WHERE orderId=?").get(id)!;
  if (row.job) return { id, job: row.job };
  db.prepare(
    "INSERT INTO ops_attempts(orderId,attempts,lastAt) VALUES(?,1,?) ON CONFLICT(orderId) DO UPDATE SET attempts=attempts+1,lastAt=excluded.lastAt",
  ).run(id, Date.now());
  try {
    if (!(await check("Connect", port)).ok) throw Error();
    const r = await fetch(loop(port, "hooks/vendas"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": String(row.token),
      },
      body: String(row.payload),
      signal: AbortSignal.timeout(3500),
      redirect: "error",
    });
    if (!r.ok) throw Error();
    const job = z
      .string()
      .min(1)
      .max(120)
      .parse((await r.json()).id);
    db.prepare(
      "UPDATE sales_outbox SET job=? WHERE orderId=? AND job IS NULL",
    ).run(job, id);
    db.prepare("UPDATE ops_attempts SET acceptedAt=? WHERE orderId=?").run(
      Date.now(),
      id,
    );
    return { id, job };
  } catch {
    throw new Problem(
      503,
      "Envio pendente. Confira o Connect e tente novamente com o mesmo pedido.",
    );
  }
}
const patterns: Partial<
  Record<Area | "connect" | "flow" | "helpdesk", RegExp>
> = {
  batches:
    /\bag[- #]?\d+|agrupad|parcelas?|devolu|devolvid|entregas? parcia(?:l|is)/,
  ops: /monitoramento|reconcilia|falhas? de acesso|fila de envios?|diverg[êe]ncias? de estoque/,
  lab: /protheus|simula|advpl|mapeamento/,
  fiscal: /nf-?e|nota|fiscal|xml|imposto/,
  tms: /entreg|despach|atraso|transport|rastre|remessa|frete/,
  wms: /estoque|separ|armaz|reserv|saldo|sku|warehouse/,
  bi: /indicad|receita|total|relat|faturamento|intelligence/,
  flow: /aprov|al[cç]ada|flow/,
  connect: /integra|webhook|connect|execu/,
  helpdesk: /chamado|ticket|suporte|help desk/,
  sales: /pedido|cliente|venda|crm|empresa/,
};
export async function ask(
  db: DatabaseSync,
  a: Actor,
  body: unknown,
  model: ReturnType<typeof localRouter>,
  demo: boolean,
) {
  const { text } = z
    .strictObject({ text: z.string().trim().min(2).max(240) })
    .parse(body);
  const phrase = text.toLocaleLowerCase("pt-BR");
  if (
    /\b(?:percurso|ecossistema|receb[ií]vel|recebimento do pv|baixa do pv|hd[- #]?\d+)\b/.test(
      phrase,
    )
  ) {
    if (a.role !== "admin")
      throw new Problem(403, "Consulta exclusiva da administração.");
    const overview = /ecossistema/.test(phrase);
    const facts: string[] = [];
    const ref = phrase.match(/\b(?:pv|pedido)\s*[- #]?\s*(\d{1,9})\b/)?.[1];
    const hd = phrase.match(/\bhd[- #]?(\d{1,9})\b/)?.[1];
    const ticket = hd ? "HD-" + hd.padStart(5, "0") : null;
    const customer = phrase.match(/\bcliente\s+(.+?)\s*[?.!]*$/)?.[1]?.trim();
    const key = phrase.match(/\bpercurso\s*#?(\d{1,9})\b/)?.[1];
    let runId: number | undefined;
    if (overview && !key && !ref && !ticket && !customer) {
      facts.push(
        "O CRM registra a proposta. O Enterprise cria o pedido e acompanha o pagamento.",
        "O Connect leva o pedido ao Protheus Lab. O Flow registra a aprovação.",
        "O Warehouse reserva e separa. O Fiscal confere a nota. A Logística acompanha a entrega.",
        "O Help Desk atende o cliente e o Intelligence reúne os indicadores.",
      );
    } else {
      const profile = db
        .prepare("SELECT value FROM settings WHERE key='profile'")
        .get()?.value;
      if (profile !== "demo" && profile !== "sandbox")
        throw new Problem(403, "O percurso só está disponível em simulação.");
      const latest =
        /^(?:como est[aá] o |consultar |ver |qual [eé] o )?(?:[uú]ltimo )?(?:percurso|receb[ií]vel)(?: (?:atual|mais recente))?[?.!]*$/.test(
          phrase,
        );
      if (!latest && !key && !ref && !ticket && !customer)
        throw new Problem(
          400,
          "Informe o número do percurso, do pedido ou do chamado.",
        );
      const r = db
        .prepare(
          "SELECT r.*,c.orderId AS bill, c.receivedAt, e.title, e.detail, e.failed FROM scenario_runs r LEFT JOIN scenario_receivables c ON c.orderId=r.orderId JOIN scenario_events e ON e.runId=r.id AND e.version=r.version WHERE (? IS NULL OR r.id=?) AND (? IS NULL OR r.orderId=?) AND (? IS NULL OR r.ticket=?) AND (? IS NULL OR r.customer=? COLLATE NOCASE) ORDER BY r.id DESC LIMIT 1",
        )
        .get(
          key ?? null,
          key ?? null,
          ref ?? null,
          ref ?? null,
          ticket,
          ticket,
          customer ?? null,
          customer ?? null,
        );
      if (r) {
        runId = Number(r.id);
        facts.push(
          (r.orderId ? orderNo(Number(r.orderId)) : "Proposta") +
            " · " +
            r.customer +
            " · " +
            money(Number(r.totalCents)),
          (r.failed ? "Atenção · " : "") + r.title + " · " + r.detail,
          r.receivedAt
            ? "Pagamento recebido · " + money(Number(r.totalCents))
            : r.bill
              ? "Pagamento em aberto"
              : r.orderId
                ? "Aguardando autorização da nota"
                : "Aguardando criação do pedido",
        );
        if (r.ticket)
          facts.push(
            "Chamado " +
              r.ticket +
              (r.next === "cash" || !r.next
                ? " encerrado"
                : " em acompanhamento"),
          );
      } else if (latest)
        facts.push(
          "Abra Ecossistema e inicie uma venda para acompanhar o percurso.",
        );
    }
    return {
      area: "scenario",
      source: "EDY Suite",
      pv: 0,
      runId,
      facts,
      mode: "Busca local",
      draft: runId
        ? "Revisar o percurso " + runId
        : "Conferir a operação integrada",
    };
  }
  const tracking =
    phrase.match(/\b(?:exp|rte)-\d+\b/)?.[0] ||
    phrase.match(/rastreio\s+(?:do\s+)?([a-z0-9_.-]*\d[a-z0-9_.-]*)\b/)?.[1] ||
    "";
  const rule = (Object.keys(patterns) as (keyof typeof patterns)[]).find((k) =>
    patterns[k]!.test(phrase),
  );
  const explicit =
    rule === "ops" || rule === "batches"
      ? rule
      : tracking
        ? "tms"
        : phrase.includes("enterprise")
          ? "bi"
          : phrase.includes("connect")
            ? "connect"
            : phrase.includes("flow")
              ? "flow"
              : rule || (/\bpv-?\d+/.test(phrase) ? "sales" : undefined);
  const m = explicit ? null : await model.predict(text);
  const use = !!m && m.confidence >= 0.72;
  const fallback = /prateleira|inventário|depósito/.test(phrase)
    ? "wms"
    : /em rota|encomenda/.test(phrase)
      ? "tms"
      : null;
  const match = explicit || (use ? m.area : fallback);
  if (!match)
    throw new Problem(
      400,
      "Informe a área, o cliente ou o número do pedido para refinar a busca.",
    );
  const area: Area =
    match === "connect" || match === "flow"
      ? "hub"
      : match === "helpdesk"
        ? "bi"
        : match;
  if (
    (phrase.includes("enterprise") && !allowed(a.role, "bi")) ||
    !allowed(a.role, area) ||
    (area === "hub" && a.role !== "admin")
  )
    throw new Problem(403, "Esta consulta exige acesso a outra área.");
  const ref = phrase.match(/\b(?:pv|pedido)\s*[-#]?\s*(\d{1,9})\b/)?.[1];
  const sku = phrase.match(/\b[a-z]{2,8}-\d{2,10}\b/)?.[0] || "";
  const facts: string[] = [];
  let pv = Number(ref || 0);
  const skuNames = [
    "coletor",
    "leitor",
    "impressora",
    "bobina",
    "terminal",
    "balanca",
    "roteador",
    "lacre",
  ];
  const productName = skuNames.find((v) => fold(phrase).includes(v)) || "";
  const add = (sql: string, ...params: (string | number)[]) =>
    db.prepare(sql).all(...params);
  if (area === "hub") {
    const s = demo
      ? (await services()).find((s) => s.name.toLowerCase() === match)
      : undefined;
    facts.push(
      s ? s.name + " · " + s.info : "Conector local desativado neste ambiente.",
    );
  } else if (area === "batches") {
    const groups = assistantGroups(db, phrase, pv);
    if (groups.length === 1 && !pv) pv = groups[0].pv;
    facts.push(...groups.map((g) => g.text));
  } else if (area === "ops") {
    const s = operatingTotals(db);
    facts.push(
      "Envios pendentes · " +
        s.pending +
        " · Aceitos pelo Connect · " +
        s.accepted,
      "Divergências entre reservas e estoque · " + s.mismatches,
      "Falhas registradas nas últimas 24 horas · " + s.errors,
    );
  } else if (match === "helpdesk" || phrase.includes("enterprise")) {
    const source = match === "helpdesk" ? "helpdesk" : "enterprise";
    const f = db.prepare("SELECT * FROM bi_feeds WHERE source=?").get(source);
    facts.push(
      !f
        ? "Importe o resumo em Intelligence para consultar os dados."
        : source === "helpdesk"
          ? f.open +
            " de " +
            f.total +
            " chamados em aberto · " +
            f.critical +
            " críticos"
          : f.total + " vendas · " + money(Number(f.cents)) + " no Enterprise",
    );
  } else if (area === "bi") {
    const n = db
      .prepare(
        "SELECT count(*) n,coalesce(sum(qty*unitCents),0) value FROM orders WHERE status!='cancelled'",
      )
      .get()!;
    facts.push(
      n.n +
        " pedidos ativos ou entregues · " +
        money(Number(n.value)) +
        " em vendas",
    );
  } else if (area === "fiscal") {
    const num = phrase.match(/\b(\d{3,9})\b/)?.[1] || "";
    for (const r of add(
      "SELECT * FROM fiscal_notes WHERE CASE WHEN ?>0 THEN orderId=? WHEN ?!='' THEN number=? ELSE status!='checked' END ORDER BY id DESC LIMIT 6",
      Number(ref || 0),
      Number(ref || 0),
      num,
      num,
    ))
      facts.push(
        "NF-e " +
          r.number +
          " · " +
          r.issuer +
          " · " +
          money(Number(r.cents)) +
          " · " +
          {
            checked: "Conferida",
            divergent: "Divergente",
            pending: "Pendente",
            escalated: "Em revisão",
          }[String(r.status)],
      );
  } else if (
    area === "wms" &&
    !ref &&
    (/saldo|estoque|sku|dispon|prateleira|inventário|depósito/.test(phrase) ||
      Boolean(productName))
  ) {
    for (const p of add(
      "SELECT * FROM products WHERE (?='' OR lower(sku)=?) AND instr(fold(name),?)>0 ORDER BY stock-reserved LIMIT 8",
      sku,
      sku,
      productName,
    ))
      facts.push(
        p.sku +
          " · " +
          p.name +
          " · " +
          (Number(p.stock) - Number(p.reserved)) +
          " disponíveis em " +
          p.location,
      );
  } else {
    const named = phrase
      .match(
        /\b(?:cliente|empresa|pedidos? (?:de|da|do))\s+(?:do cliente |da empresa )?([^?!.,]+)/u,
      )?.[1]
      ?.trim()
      .replace(/^(cliente|empresa) /, "");
    let where = "",
      args: (string | number)[] = [];
    if (ref) {
      where = "o.id=?";
      args = [Number(ref)];
    } else if (tracking) {
      where = "lower(s.tracking)=?";
      args = [tracking];
    } else if (sku) {
      where = "lower(p.sku)=?";
      args = [sku];
    } else if (named) {
      where = "instr(fold(o.customer),?)>0";
      args = [fold(named)];
    } else if (area === "tms") {
      const city = phrase
        .match(
          /(?:em rota|entregas?|remessas?)\s+(?:para|em)\s+([^?.!,]+)/u,
        )?.[1]
        ?.trim();
      where = /chegaram|entregues|recebid/.test(phrase)
        ? "o.status='delivered'"
        : "o.status='shipped'";
      if (city) {
        where += " AND fold(o.city)=?";
        args.push(fold(city));
      }
      if (/atras/.test(phrase)) {
        where += " AND s.dueAt<?";
        args.push(Date.now());
      }
    } else if (area === "wms")
      where = "o.status IN ('confirmed','reserved','picked')";
    else where = "1";
    const rows = add(
      "SELECT o.*,p.sku FROM orders o JOIN products p ON p.id=o.productId LEFT JOIN tms_shipments s ON s.orderId=o.id WHERE " +
        where +
        " ORDER BY o.id DESC LIMIT 5",
      ...args,
    ) as (Order & { sku: string })[];
    for (const o of rows.slice(0, 5)) {
      let extra = "";
      if (area === "tms") {
        const s = db
          .prepare(
            "SELECT tracking,carrier,dueAt,deliveredAt FROM tms_shipments WHERE orderId=?",
          )
          .get(o.id);
        if (s)
          extra =
            " · " +
            o.city +
            " · " +
            s.carrier +
            " " +
            s.tracking +
            (s.deliveredAt ? " · Entregue em " : " · Previsão ") +
            new Date(Number(s.deliveredAt || s.dueAt)).toLocaleDateString(
              "pt-BR",
            );
      }
      if (area === "lab")
        extra = db
          .prepare("SELECT 1 FROM lab_receipts WHERE orderId=?")
          .get(o.id)
          ? " · Simulado"
          : " · Sem simulação";
      facts.push(
        orderNo(o.id) +
          " · " +
          o.customer +
          " · " +
          o.qty +
          " × " +
          o.sku +
          " · " +
          stageName[o.status] +
          extra,
      );
    }
  }
  return {
    facts,
    pv,
    area,
    source: match === "helpdesk" ? "Help Desk · Intelligence" : areaName[area],
    mode: use && m.area === match ? "Qwen · LoRA" : "Busca local",
    draft:
      "Verificar " +
      (ref ? orderNo(Number(ref)) : areaName[area]) +
      " — " +
      text.slice(0, 92),
  };
}
