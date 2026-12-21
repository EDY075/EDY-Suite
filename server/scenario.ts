import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  money,
  orderNo,
  Problem,
  type Actor,
  type Product,
} from "../shared.ts";
import {
  steps,
  type Step,
  type Run,
  type ScenarioOverview,
  type ScenarioEvent,
} from "../scenario.ts";
import * as sales from "./sales.ts";
import * as lab from "./lab.ts";
import * as wms from "./wms.ts";
import * as fiscal from "./fiscal.ts";
import * as tms from "./tms.ts";
import * as hub from "./hub.ts";

const id = z.number().int().positive();
const start = z.strictObject({
  variant: z.enum(["standard", "delay", "retry"]),
});
const advance = z.strictObject({ id, version: id });
const querySchema = z.strictObject({
  id: z.coerce.number().int().positive().optional(),
});
const customer = "Horizonte Distribuição",
  city = "São Paulo",
  qty = 4;
const code = (prefix: string, n: number) =>
  prefix + "-" + String(n).padStart(5, "0");
const scope = { company: "01", branch: "01" };
const balance = z.object({
  stock: z.number().int().nonnegative(),
  reserved: z.number().int().nonnegative(),
  available: z.number().int().nonnegative(),
});

function requireUnits(available: number) {
  if (available < qty)
    throw new Problem(
      409,
      "Saldo insuficiente. No Warehouse, registre uma entrada de pelo menos " +
        (qty - available) +
        " un. de COL-100 e tente novamente.",
    );
}

export function init(db: DatabaseSync) {
  db.exec(`
CREATE TABLE IF NOT EXISTS scenario_runs(
 id INTEGER PRIMARY KEY, variant TEXT NOT NULL, customer TEXT NOT NULL, city TEXT NOT NULL,
 productId INTEGER NOT NULL REFERENCES products(id), qty INTEGER NOT NULL, totalCents INTEGER NOT NULL,
 orderId INTEGER UNIQUE REFERENCES orders(id), orderVersion INTEGER, version INTEGER NOT NULL DEFAULT 0, next TEXT,
 noteId INTEGER UNIQUE REFERENCES fiscal_notes(id), taskId INTEGER UNIQUE REFERENCES tasks(id), ticket TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS scenario_events(
 runId INTEGER NOT NULL REFERENCES scenario_runs(id), version INTEGER NOT NULL, step TEXT NOT NULL, at INTEGER NOT NULL,
 actor TEXT NOT NULL, ref TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
 failed INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(runId,version)
);
CREATE TABLE IF NOT EXISTS scenario_receivables(
 orderId INTEGER PRIMARY KEY REFERENCES orders(id), cents INTEGER NOT NULL CHECK(cents>0),
 createdAt INTEGER NOT NULL, receivedAt INTEGER, proof TEXT UNIQUE, CHECK((receivedAt IS NULL)=(proof IS NULL))
);`);
}

export function seed(_db: DatabaseSync) {}

function authorize(db: DatabaseSync, a: Actor) {
  const profile = db
    .prepare("SELECT value FROM settings WHERE key='profile'")
    .get()?.value;
  if (a.role !== "admin" || (profile !== "demo" && profile !== "sandbox"))
    throw new Problem(
      403,
      "Percurso disponível apenas para administradores no ambiente de simulação.",
    );
}

function get(db: DatabaseSync, key: number): Run {
  const current = db
    .prepare(
      `SELECT r.id,r.variant,r.customer,r.city,p.sku,p.name AS product,r.qty,r.totalCents,
 r.orderId,r.version,r.next,p.stock,p.reserved,p.stock-p.reserved AS available,s.tracking,r.ticket,f.number AS invoice,
 CASE WHEN c.receivedAt IS NOT NULL THEN c.cents ELSE 0 END AS receivedCents
 FROM scenario_runs r JOIN products p ON p.id=r.productId
 LEFT JOIN tms_shipments s ON s.orderId=r.orderId
 LEFT JOIN fiscal_notes f ON f.id=r.noteId
 LEFT JOIN scenario_receivables c ON c.orderId=r.orderId
 WHERE r.id=?`,
    )
    .get(key) as Omit<Run, "events"> | undefined;
  if (!current) throw new Problem(404, "Percurso não encontrado.");
  const events = db
    .prepare(
      "SELECT step,at,title,detail,ref,failed,payload FROM scenario_events WHERE runId=? ORDER BY version",
    )
    .all(key)
    .map(({ failed, payload, ...row }) => ({
      ...row,
      ...(failed ? { failed: true } : {}),
      payload: JSON.parse(String(payload)),
    })) as ScenarioEvent[];
  if (current.next === null) {
    const snapshot = balance.safeParse(events.at(-1)?.payload?.snapshot);
    if (snapshot.success) return { ...current, ...snapshot.data, events };
  }
  return { ...current, events };
}

export function read(
  db: DatabaseSync,
  a: Actor,
  route: string,
  query: Record<string, string>,
): ScenarioOverview {
  authorize(db, a);
  if (route !== "overview") throw new Problem(404, "Consulta indisponível.");
  const { id } = querySchema.parse(query);
  const history = db
    .prepare(
      "SELECT id,customer,next,orderId,variant FROM scenario_runs ORDER BY id DESC LIMIT 20",
    )
    .all() as ScenarioOverview["history"];
  const key = id ?? history[0]?.id;
  return { run: key ? get(db, key) : null, history };
}

type Receipt = {
  ref: string;
  title: string;
  detail: string;
  payload: Record<string, unknown>;
  failed?: boolean;
};

function record(db: DatabaseSync, a: Actor, run: Run, event: Receipt) {
  const { next: step, id, version } = run;
  if (!step) throw new Problem(409, "O percurso já foi encerrado.");
  const next = event.failed ? step : (steps[steps.indexOf(step) + 1] ?? null);
  const updated = db
    .prepare(
      `UPDATE scenario_runs SET next=?,version=version+1,
 orderVersion=(SELECT version FROM orders WHERE id=scenario_runs.orderId)
 WHERE id=? AND version=? AND next=?
 RETURNING orderId`,
    )
    .get(next, id, version, step);
  if (!updated) throw new Problem(409, "O percurso mudou. Atualize a página.");
  const at = Date.now();
  db.prepare(
    "INSERT INTO scenario_events(runId,version,step,at,actor,ref,title,detail,failed,payload) VALUES(?,?,?,?,?,?,?,?,?,?)",
  ).run(
    id,
    version + 1,
    step,
    at,
    a.id,
    event.ref,
    event.title,
    event.detail,
    event.failed ? 1 : 0,
    JSON.stringify({
      simulation: true,
      runId: id,
      orderId: updated.orderId,
      ...event.payload,
      ...(step === "cash" ? { snapshot: { at, ...balance.parse(run) } } : {}),
    }),
  );
  return get(db, id);
}

export function write(
  db: DatabaseSync,
  a: Actor,
  route: string,
  body: unknown,
): Run {
  authorize(db, a);
  if (route === "start") {
    const { variant } = start.parse(body);
    const product = db
      .prepare("SELECT * FROM products WHERE sku='COL-100'")
      .get() as Product | undefined;
    if (!product)
      throw new Problem(409, "Cadastre o produto COL-100 antes de iniciar.");
    requireUnits(product.stock - product.reserved);
    const key = Number(
      db
        .prepare(
          "INSERT INTO scenario_runs(variant,customer,city,productId,qty,totalCents,next) VALUES(?,?,?,?,?,?,'crm')",
        )
        .run(variant, customer, city, product.id, qty, qty * product.cents)
        .lastInsertRowid,
    );
    sales.write(db, a, "import", {
      csv: "nome,cidade\n" + customer + "," + city,
    });
    return record(db, a, get(db, key), {
      ref: code("CRM", key),
      title: "Proposta aceita",
      detail:
        customer + " confirmou a compra de quatro coletores para " + city + ".",
      payload: {
        customer,
        city,
        sku: product.sku,
        qty,
        unitCents: product.cents,
        totalCents: qty * product.cents,
        status: "won",
      },
    });
  }
  if (route !== "advance") throw new Problem(404, "Ação indisponível.");
  const { id, version } = advance.parse(body);
  const run = get(db, id);
  if (run.version !== version)
    throw new Problem(409, "O percurso mudou. Atualize a página.");
  if (!run.next) throw new Problem(409, "O percurso já foi encerrado.");
  return record(db, a, run, execute(db, a, run, run.next));
}

function execute(db: DatabaseSync, a: Actor, r: Run, step: Step): Receipt {
  if (step === "reserve" || step === "enterprise") requireUnits(r.available);
  if (step === "enterprise") {
    const p = db
      .prepare("SELECT id,cents FROM products WHERE sku=?")
      .get(r.sku);
    if (!p || Number(p.cents) * r.qty !== r.totalCents)
      throw new Problem(409, "O preço mudou. Abra uma nova proposta.");
    const sale = sales.write(db, a, "create", {
      customer: r.customer,
      city: r.city,
      productId: p.id,
      qty: r.qty,
    });
    if (!sale.id) throw new Problem(409, "Confira o cadastro do pedido.");
    db.prepare("UPDATE scenario_runs SET orderId=? WHERE id=?").run(
      sale.id,
      r.id,
    );
    return {
      ref: orderNo(sale.id),
      title: "Pedido confirmado",
      detail:
        "A proposta virou um pedido de " +
        money(r.totalCents) +
        ". O saldo do estoque permanece livre.",
      payload: {
        source: r.events[0].ref,
        sku: r.sku,
        qty: r.qty,
        customer: r.customer,
        totalCents: r.totalCents,
        status: "confirmed",
      },
    };
  }
  const orderId = r.orderId;
  if (!orderId) throw new Problem(409, "O pedido ainda não foi criado.");
  const order = db
    .prepare(
      `SELECT o.version,o.status FROM orders o JOIN scenario_runs r ON r.orderId=o.id
 WHERE r.id=? AND o.version=r.orderVersion AND o.status<>'cancelled'`,
    )
    .get(r.id);
  if (!order)
    throw new Problem(
      409,
      "O pedido mudou em outra área. Confira o pedido na Central antes de iniciar outro percurso.",
    );
  const command = { id: orderId, version: Number(order.version) };
  const pv = orderNo(orderId);
  const last = r.events.at(-1)!;
  const delayed = r.variant === "delay";
  switch (step) {
    case "connect":
      return {
        ref: code("ENV", r.id),
        title: "Envio aceito",
        detail:
          "O Connect recebeu o pedido e separou os dados para o sistema de destino.",
        payload: {
          event: "order.confirmed",
          idempotencyKey: "suite-" + r.id + "-" + pv,
          pedido: pv,
          cliente: r.customer,
          valor: r.totalCents / 100,
          status: "accepted",
        },
      };
    case "protheus": {
      const mapping = lab
        .read(db, a, "list", { ...scope, q: pv })
        .items.find((item) => item.id === orderId);
      if (!mapping)
        throw new Problem(
          409,
          "Confira o mapeamento do pedido no Protheus Lab.",
        );
      const result = lab.write(db, a, "simulate", {
        ...scope,
        ...command,
        customerVersion: mapping.customerVersion,
        skuVersion: mapping.skuVersion,
      });
      if (
        !result.receipt ||
        !result.snapshot ||
        result.snapshot.totalCentavos !== r.totalCents
      )
        throw new Problem(409, "O recibo não corresponde à proposta.");
      return {
        ref: result.receipt,
        title: "Pedido reconhecido",
        detail:
          "O Protheus Lab conferiu os códigos do cliente, da loja e do produto. O total confere com a venda.",
        payload: {
          source: last.ref,
          request: result.snapshot,
          receipt: result.receipt,
          status: "accepted",
        },
      };
    }
    case "flow": {
      const receipt = db
        .prepare(
          "SELECT original FROM lab_receipts WHERE orderId=? AND company=? AND branch=?",
        )
        .get(orderId, scope.company, scope.branch);
      const total =
        receipt && JSON.parse(String(receipt.original)).totalCentavos;
      if (total !== r.totalCents)
        throw new Problem(409, "Confira o valor no recibo do Protheus Lab.");
      return {
        ref: code("FLW", r.id),
        title: "Venda aprovada",
        detail:
          "A gestão conferiu o valor de " +
          money(total) +
          " e liberou a separação para o armazém.",
        payload: {
          source: last.ref,
          process: "Liberação de venda",
          stage: "Gestão comercial",
          system: "Flow",
          totalCents: total,
          decision: "approved",
        },
      };
    }
    case "reserve":
    case "pick": {
      wms.write(db, a, step, command);
      const balance = db
        .prepare(
          "SELECT stock,reserved,stock-reserved AS available,location FROM products WHERE sku=?",
        )
        .get(r.sku)!;
      return {
        ref: pv,
        title: step === "reserve" ? "Estoque reservado" : "Itens separados",
        detail:
          step === "reserve"
            ? "Quatro unidades foram reservadas. Restam " +
              balance.available +
              " disponíveis para outras vendas."
            : "O armazém separou os coletores na posição " +
              balance.location +
              ". A baixa só ocorre na saída.",
        payload: { sku: r.sku, qty: r.qty, operation: step, ...balance },
      };
    }
    case "fiscal":
      return invoice(db, a, r, orderId);
    case "ship": {
      if (
        !r.invoice ||
        !db
          .prepare(
            "SELECT 1 FROM fiscal_notes WHERE orderId=? AND status='checked' AND number=? AND cents=?",
          )
          .get(orderId, r.invoice, r.totalCents)
      )
        throw new Problem(
          409,
          "O despacho exige uma nota conferida para este pedido.",
        );
      const tracking = code("RTE", 900000 + orderId),
        carrier = "Via Sul";
      tms.write(db, a, "ship", { ...command, carrier, tracking, days: 2 });
      return {
        ref: tracking,
        title: "Carga despachada",
        detail:
          "A Via Sul recebeu os quatro coletores. O estoque físico passou de " +
          r.stock +
          " para " +
          (r.stock - r.qty) +
          " unidades.",
        payload: {
          invoice: r.invoice,
          carrier,
          tracking,
          days: 2,
          stockBefore: r.stock,
          stockAfter: r.stock - r.qty,
        },
      };
    }
    case "tracking": {
      const kind = delayed ? "incident" : "progress";
      const note = delayed
        ? "Acesso interrompido na rota. A transportadora informou atraso."
        : "A carga saiu da unidade de distribuição para o endereço de entrega.";
      tms.write(db, a, "event", { ...command, kind, note });
      if (delayed) {
        const task = db
          .prepare(
            "SELECT t.id FROM tasks t JOIN tms_events e ON t.source='Rastreio #'||e.id WHERE e.orderId=? AND e.kind='incident' ORDER BY e.id DESC LIMIT 1",
          )
          .get(orderId);
        if (!task)
          throw new Problem(
            409,
            "Não foi possível identificar a tarefa gerada pela ocorrência.",
          );
        db.prepare("UPDATE scenario_runs SET taskId=? WHERE id=?").run(
          task.id,
          r.id,
        );
      }
      return {
        ref: r.tracking!,
        title: delayed ? "Atraso na rota" : "A caminho do cliente",
        detail:
          note + (delayed ? " A Central abriu uma tarefa para a equipe." : ""),
        payload: { kind, note, tracking: r.tracking, taskId: taskId(db, r.id) },
      };
    }
    case "helpdesk": {
      const ticket = code("HD", r.id);
      const task =
        taskId(db, r.id) ??
        hub.write(db, a, "task", {
          title: "Confirmar entrega do " + pv + " · " + ticket,
          area: "tms",
        }).id;
      db.prepare("UPDATE scenario_runs SET ticket=?,taskId=? WHERE id=?").run(
        ticket,
        task,
        r.id,
      );
      return {
        ref: ticket,
        title: "Chamado aberto",
        detail: delayed
          ? "O Help Desk vinculou o atraso à tarefa da Central. A equipe vai confirmar a chegada com o cliente."
          : "O cliente pediu uma atualização. A equipe consultou o rastreio e vai acompanhar a entrega.",
        payload: {
          tracking: r.tracking,
          ticket,
          taskId: task,
          reason: delayed ? "delay" : "tracking",
          status: "open",
        },
      };
    }
    case "deliver": {
      const proof = code("ENT", orderId),
        task = taskId(db, r.id);
      if (!r.ticket || !task)
        throw new Problem(409, "Confira a tarefa de atendimento.");
      tms.write(db, a, "deliver", {
        ...command,
        proof: "Recebimento confirmado · " + proof,
      });
      const state = db
        .prepare("SELECT version,done FROM tasks WHERE id=?")
        .get(task);
      if (!state)
        throw new Problem(409, "A tarefa de atendimento não foi encontrada.");
      if (state.done === null)
        hub.write(db, a, "finish", { id: task, version: state.version });
      return {
        ref: proof,
        title: "Entrega confirmada",
        detail:
          "A transportadora registrou o comprovante. O chamado " +
          r.ticket +
          " foi encerrado com a entrega.",
        payload: {
          tracking: r.tracking,
          proof,
          taskId: task,
          ticket: r.ticket,
          status: "closed",
        },
      };
    }
    case "cash": {
      const proof = code("REC", orderId);
      if (
        order.status !== "delivered" ||
        !db
          .prepare(
            "UPDATE scenario_receivables SET receivedAt=?,proof=? WHERE orderId=? AND cents=? AND receivedAt IS NULL",
          )
          .run(Date.now(), proof, orderId, r.totalCents).changes
      )
        throw new Problem(409, "Confira a entrega e o valor a receber.");
      return {
        ref: proof,
        title: "Pagamento conciliado",
        detail:
          "O financeiro recebeu " +
          money(r.totalCents) +
          ". A nota e o pedido estão quitados.",
        payload: {
          invoice: r.invoice,
          receivable: code("CR", orderId),
          proof,
          cents: r.totalCents,
          outstandingCents: 0,
          status: "paid",
        },
      };
    }
    default:
      throw new Problem(409, "Etapa indisponível.");
  }
}

function taskId(db: DatabaseSync, key: number) {
  const id = db
    .prepare("SELECT taskId FROM scenario_runs WHERE id=?")
    .get(key)?.taskId;
  return id ? Number(id) : null;
}

function invoice(db: DatabaseSync, a: Actor, r: Run, orderId: number): Receipt {
  const retry = r.events.some(
    (event) => event.step === "fiscal" && event.failed,
  );
  const discrepancy = r.variant === "retry" && !retry;
  const number = String(800000 + orderId);
  const date = new Date().toISOString();
  const units = r.qty + (discrepancy ? 1 : 0);
  const unitCents = r.totalCents / r.qty;
  const amount = ((unitCents * units) / 100).toFixed(2);
  const key =
    "35" +
    date.slice(2, 7).replace("-", "") +
    "00000000000000" +
    "55999" +
    number.padStart(9, "0") +
    "1000000000";
  const xml = `<NFe><infNFe Id="NFe${key}"><ide><mod>55</mod><serie>999</serie><nNF>${number}</nNF><dhEmi>${date}</dhEmi></ide>
 <emit><CNPJ>00000000000000</CNPJ><xNome>Distribuição EDY</xNome></emit>
 <det><prod><cProd>COL-100</cProd><qCom>${units}</qCom><vUnCom>${(unitCents / 100).toFixed(2)}</vUnCom><vProd>${amount}</vProd></prod></det>
 <total><ICMSTot><vProd>${amount}</vProd><vNF>${amount}</vNF></ICMSTot></total></infNFe></NFe>`;
  const preview = fiscal.write(db, a, "preview", { xml, orderId });
  const request = {
    invoice: number,
    series: "999",
    sku: r.sku,
    qty: units,
    unitCents,
    totalCents: preview.cents,
  };
  if (preview.issues.length) {
    if (!discrepancy) throw new Problem(409, preview.issues.join(" "));
    return {
      ref: "NF-e " + number,
      title: "Quantidade recusada",
      failed: true,
      detail:
        "A nota informa cinco coletores e o pedido prevê quatro. Corrija a quantidade e reenvie antes de despachar.",
      payload: {
        request,
        status: "rejected",
        issues: preview.issues,
        expectedQty: r.qty,
      },
    };
  }
  const note = fiscal.write(db, a, "import", { xml, orderId });
  if (!("id" in note))
    throw new Problem(409, "Não foi possível registrar a nota.");
  fiscal.write(db, a, "review", {
    id: note.id,
    version: note.version,
    action: "check",
  });
  db.prepare("UPDATE scenario_runs SET noteId=? WHERE id=?").run(note.id, r.id);
  db.prepare(
    "INSERT INTO scenario_receivables(orderId,cents,createdAt) VALUES(?,?,?)",
  ).run(orderId, note.cents, Date.now());
  return {
    ref: "NF-e " + number,
    title: retry ? "Nota corrigida e autorizada" : "Nota autorizada",
    detail:
      "A nota confere com as quatro unidades do pedido. O financeiro registrou " +
      money(note.cents) +
      " a receber.",
    payload: {
      request,
      status: "authorized",
      protocol: code("AUT", orderId),
      receivable: code("CR", orderId),
      outstandingCents: note.cents,
      attempt: retry ? 2 : 1,
    },
  };
}
