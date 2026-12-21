import type { DatabaseSync } from "node:sqlite";
import {
  allowed,
  money,
  orderNo,
  Problem,
  type Actor,
  type Area,
} from "../shared.ts";
import type { Plan } from "./operator.ts";

type Issue = { key: string; area: Area; title: string; detail?: string };
const batch = 5;
const proposal = "Abrir tarefas do relatório de riscos";
export function findings(db: DatabaseSync, actor: Actor) {
  const rows: Issue[] = [];
  const has = (area: Area) => allowed(actor.role, area);
  if (has("tms")) {
    const shipments = db
      .prepare(
        "SELECT o.id,o.version,s.dueAt,o.unitCents*o.qty amount, (SELECT id FROM tms_events e WHERE e.orderId=o.id AND e.kind='incident' ORDER BY e.id DESC LIMIT 1) event FROM tms_shipments s JOIN orders o ON o.id=s.orderId WHERE o.status='shipped' AND s.dueAt<? ORDER BY EXISTS(SELECT 1 FROM tasks WHERE source='Diagnóstico delivery/'||o.id||'/'||o.version||'/'||coalesce((SELECT max(id) FROM tms_events WHERE orderId=o.id AND kind='incident'),0)),s.dueAt,o.id LIMIT 6",
      )
      .all(Date.now());
    for (const row of shipments)
      rows.push({
        key:
          "delivery/" +
          row.id +
          "/" +
          row.version +
          "/" +
          String(row.event ?? 0),
        area: "tms",
        title:
          "Revisar prazo em atraso do " +
          orderNo(Number(row.id)) +
          (row.event
            ? " · ocorrência #" + row.event
            : " · motivo não registrado"),
        detail:
          (has("bi") ? "Venda de " + money(Number(row.amount)) + ". " : "") +
          (row.event
            ? String(
                db
                  .prepare("SELECT note FROM tms_events WHERE id=?")
                  .get(row.event)?.note ?? "",
              )
                .slice(0, 100)
                .replace(/[.!?]+$/, "")
            : ""),
      });
  }
  if (has("wms")) {
    const stock = db
      .prepare(
        "SELECT p.id,p.version,p.sku,p.stock-p.reserved available,sum(o.qty) demand FROM products p JOIN orders o ON p.id=o.productId AND o.status='confirmed' GROUP BY p.id HAVING sum(o.qty)>p.stock-p.reserved ORDER BY ('Diagnóstico stock/'||p.id||'/'||p.version||'/'||sum(o.qty)) IN (SELECT source FROM tasks WHERE source IS NOT NULL),p.id LIMIT 6",
      )
      .all();
    for (const row of stock)
      rows.push({
        key: "stock/" + row.id + "/" + row.version + "/" + row.demand,
        area: "wms",
        title:
          "Repor " +
          row.sku +
          " · " +
          row.available +
          " disponíveis para " +
          row.demand +
          " solicitados",
      });
  }
  if (has("fiscal")) {
    const notes = db
      .prepare(
        "SELECT n.id,n.version,n.cents,o.id pv,o.version ov,o.qty*o.unitCents ordered FROM fiscal_notes n JOIN orders o ON n.orderId=o.id WHERE n.status IN ('divergent','escalated') AND n.cents<>o.qty*o.unitCents ORDER BY EXISTS(SELECT 1 FROM tasks WHERE source='Diagnóstico amount/'||n.id||'/'||n.version||'/'||o.version),n.id LIMIT 6",
      )
      .all();
    for (const row of notes)
      rows.push({
        key: "amount/" + row.id + "/" + row.version + "/" + row.ov,
        area: "fiscal",
        title:
          "Conciliar valores do " +
          orderNo(Number(row.pv)) +
          " · nota de " +
          money(Number(row.cents)) +
          " e pedido de " +
          money(Number(row.ordered)),
      });
  }
  if (actor.role === "admin") {
    for (const row of db
      .prepare(
        "SELECT r.orderId,r.cents,o.qty*o.unitCents ordered FROM scenario_receivables r JOIN orders o ON r.orderId=o.id WHERE r.cents<>o.qty*o.unitCents ORDER BY EXISTS(SELECT 1 FROM tasks WHERE source='Diagnóstico finance/'||r.orderId||'/'||r.cents||'/'||o.qty*o.unitCents),r.orderId LIMIT 6",
      )
      .all()) {
      rows.push({
        key: "finance/" + row.orderId + "/" + row.cents + "/" + row.ordered,
        area: "hub",
        title:
          "Conciliar " +
          orderNo(Number(row.orderId)) +
          " · recebível de " +
          money(Number(row.cents)) +
          " e pedido de " +
          money(Number(row.ordered)),
      });
    }
  }
  return rows;
}
const source = (issue: Issue) => "Diagnóstico " + issue.key;
function pending(db: DatabaseSync, rows: Issue[]) {
  const exists = db.prepare("SELECT 1 FROM tasks WHERE source=?");
  return rows.filter((row) => !exists.get(source(row))).slice(0, batch);
}
export function report(db: DatabaseSync, actor: Actor, request = false): Plan {
  const canWrite = actor.role !== "viewer";
  const rows = findings(db, actor);
  const items = pending(db, rows);
  const scope = [
    ["tms", "prazos"],
    ["wms", "estoque"],
    ["fiscal", "valores fiscais"],
    ["hub", "recebíveis"],
  ]
    .filter(([k]) =>
      k === "hub" ? actor.role === "admin" : allowed(actor.role, k as Area),
    )
    .map(([, v]) => v);
  if (!scope.length || (request && !canWrite))
    return { answer: "Seu perfil não permite esta operação.", links: [] };
  const list = items.length ? items : rows.slice(0, batch);
  const links: Plan["links"] = [{ area: "hub", label: "Ver tarefas" }];
  const available = scope.join(", ");
  if (!rows.length)
    return {
      answer: "Sem alertas nesta consulta. Verifiquei " + available + ".",
      links,
    };
  if (request && !items.length)
    return {
      answer:
        "Os alertas deste lote já receberam tarefas. Confira a situação na Central.",
      links,
    };
  const lines = list.map(
    (row) => row.title + (row.detail ? " · " + row.detail : ""),
  );
  const details = lines.join(". ");
  const summary = "Conferência de " + available + ". " + details + ".";
  const label =
    "Criar " +
    items.length +
    (items.length === 1 ? " tarefa" : " tarefas") +
    " na Central";
  return {
    answer:
      summary +
      (rows.length > list.length ? " Exibindo uma seleção de alertas." : "") +
      (!items.length ? " Este lote já recebeu tarefas." : ""),
    evidence: {
      heading: "Conferência de " + available,
      items: lines,
      note: !items.length
        ? "Este lote já recebeu tarefas."
        : rows.length > list.length
          ? "Exibindo até cinco alertas pendentes por vez."
          : undefined,
    },
    links,
    choices: !request && items.length && canWrite ? [proposal] : undefined,
    action: request
      ? { area: "hub", route: "diagnose", label, body: { items } }
      : undefined,
  };
}

// A fila fornece uma proposta previamente confirmada e abre a transação.
export function createTasks(
  db: DatabaseSync,
  actor: Actor,
  body: Record<string, unknown>,
) {
  if (actor.role === "viewer") throw new Problem(403, "Perfil de consulta.");
  const current = pending(db, findings(db, actor));
  if (!current.length || JSON.stringify(current) !== JSON.stringify(body.items))
    throw new Problem(409, "O diagnóstico mudou. Solicite um novo relatório.");
  const put = db.prepare(
    "INSERT INTO tasks(title,area,source,owner,created) VALUES(?,?,?,?,?)",
  );
  const audit = db.prepare(
    "INSERT INTO audit(actor,area,route,ref,at) VALUES(?,?,?,?,?)",
  );
  for (const issue of current) {
    const id = put.run(
      issue.title,
      issue.area,
      source(issue),
      actor.name,
      Date.now(),
    ).lastInsertRowid;
    audit.run(actor.id, "hub", "diagnose", String(id), Date.now());
  }
  return current.length;
}
