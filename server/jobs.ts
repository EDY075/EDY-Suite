import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  allowed,
  areaName,
  Problem,
  type Actor,
  type Area,
} from "../shared.ts";
import type { Run } from "../scenario.ts";
import { plan, type Plan } from "./operator.ts";
import { atomic, type openStores } from "./tenants.ts";

type Action = NonNullable<Plan["action"]>;
type Command = Action & { sequence?: boolean };
type Link = Plan["links"][number];
type RecordRow = {
  id: string;
  actor: string;
  role: string;
  state: string;
  created: number;
  updated: number;
  command: string;
  label: string;
  message: string;
  link: string;
};
type Writer = (
  db: DatabaseSync,
  actor: Actor,
  area: Area,
  route: string,
  body: unknown,
) => { id?: number };
const routes = new Set([
  "hub/task",
  "hub/finish",
  "scenario/start",
  "scenario/advance",
  "sales/create",
  "sales/cancel",
  "wms/reserve",
  "wms/pick",
  "wms/release",
  "wms/receive",
  "wms/create",
  "lab/map",
  "tms/ship",
  "tms/event",
  "tms/deliver",
  "lab/simulate",
  "fiscal/review",
  "batches/return",
  "batches/create",
]);
const idSchema = z.strictObject({ id: z.uuid() });
const input = z.strictObject({
  text: z.string().trim().min(2).max(240),
  context: z.number().int().positive().optional(),
});
const script =
  /^(?:simular|executar|rodar|iniciar) (?:uma? |a |o )?(?:venda|percurso|simulação) complet[ao](?: (?:com atraso|com divergência|até o caixa))?(?: em segundo plano)?[.!]?$/i;
export function jobs(
  stores: ReturnType<typeof openStores>,
  users: Actor[],
  simulation: boolean,
  write: Writer,
) {
  const timers = new Map<string, NodeJS.Timeout>();
  const owners = new Map(users.map((a) => [a.id, a]));
  function check(a: Actor, c: Command) {
    if (
      a.role === "viewer" ||
      !allowed(a.role, c.area) ||
      !routes.has(c.area + "/" + c.route) ||
      (c.area === "scenario" && !simulation)
    )
      throw new Problem(403, "Sem permissão para executar esta ação.");
  }
  function prepare(db: DatabaseSync, a: Actor, body: unknown) {
    const { text, context } = input.parse(body);
    const sequence = script.test(text);
    const p: Plan | undefined = sequence
      ? {
          answer:
            "Vou criar uma venda simulada de quatro coletores para Horizonte Distribuição, reservar o estoque e seguir até a entrega e a baixa de R$ 1.500,00. Se houver uma divergência, paro para sua revisão.",
          links: [{ area: "scenario", label: "Ver ecossistema" }],
          action: {
            area: "scenario",
            route: "start",
            body: {
              variant: /atraso/i.test(text)
                ? "delay"
                : /diverg/i.test(text)
                  ? "retry"
                  : "standard",
            },
            label:
              "Executar venda completa" +
              (/com (atraso|divergência)/i.test(text)
                ? " com " + (/atraso/i.test(text) ? "atraso" : "divergência")
                : ""),
          },
        }
      : plan(db, a, text, simulation, context);
    if (!p) return;
    const { action, ...details } = p;
    const links = details.links.filter((l) => allowed(a.role, l.area));
    if (!action) return { ...details, links };
    check(a, action);
    const id = randomUUID(),
      now = Date.now();
    const link = links.find((l) => l.area === action.area) || {
      area: action.area,
      label: "Abrir " + areaName[action.area],
    };
    db.prepare(
      "DELETE FROM assistant_jobs WHERE state='draft' AND created<?",
    ).run(now - 300000);
    db.prepare(
      "INSERT INTO assistant_jobs VALUES(?,?,?,'draft',?,?,?,?,?,?)",
    ).run(
      id,
      a.id,
      a.role,
      now,
      now,
      JSON.stringify({ ...action, sequence }),
      action.label,
      "",
      JSON.stringify(link),
    );
    return { ...details, links, proposal: { id, label: action.label } };
  }
  function history(db: DatabaseSync, a: Actor) {
    const rows = db
      .prepare(
        "SELECT id,state,label,message,link,updated FROM assistant_jobs WHERE actor=? AND role=? AND state<>'draft' ORDER BY state='queued' DESC,updated DESC,rowid DESC LIMIT 20",
      )
      .all(a.id, a.role);
    return rows.map(({ link, ...r }) => ({
      ...r,
      link: JSON.parse(String(link)) as Link,
    }));
  }
  function queue(db: DatabaseSync, id: string, ms = 650) {
    if (timers.has(id)) return;
    const t = setTimeout(() => {
      timers.delete(id);
      try {
        const again = atomic(db, () => {
          const job = db
            .prepare(
              "SELECT * FROM assistant_jobs WHERE id=? AND state='queued'",
            )
            .get(id) as RecordRow | undefined;
          if (!job) return false;
          const a = owners.get(job.actor);
          if (!a || stores.forActor(a) !== db || a.role !== job.role)
            throw new Problem(403, "O acesso mudou. Revise a operação.");
          if (job.created < Date.now() - 900000)
            throw new Problem(
              409,
              "O prazo de execução expirou. Confira os registros.",
            );
          const cmd = JSON.parse(job.command) as Command;
          check(a, cmd);
          const result = write(db, a, cmd.area, cmd.route, cmd.body);
          let state = "done",
            message = "Operação concluída",
            link = JSON.parse(job.link) as Link;
          if (cmd.area === "scenario") {
            const run = result as Run,
              last = run.events.at(-1)!;
            link = {
              area: "scenario",
              run: run.id,
              label: "Abrir percurso " + run.id,
            };
            message = last.title + " · " + last.detail;
            if (last.failed) state = "review";
            else if (cmd.sequence && run.next) {
              state = "queued";
              cmd.route = "advance";
              cmd.body = { id: run.id, version: run.version };
            }
          } else if (
            cmd.area === "sales" &&
            cmd.route === "create" &&
            result.id
          ) {
            link = { area: "sales", id: result.id, label: "Abrir pedido" };
          } else if (cmd.area === "hub" && result.id)
            message =
              "Tarefa " +
              result.id +
              (cmd.route === "task" ? " criada" : " concluída");
          db.prepare(
            "UPDATE assistant_jobs SET state=?,message=?,command=?,link=?,updated=? WHERE id=?",
          ).run(
            state,
            message,
            state === "queued" ? JSON.stringify(cmd) : "{}",
            JSON.stringify(link),
            Date.now(),
            id,
          );
          return state === "queued";
        });
        if (again) queue(db, id, 800);
      } catch (e) {
        try {
          db.prepare(
            "UPDATE assistant_jobs SET state='error',command='{}',message=?,updated=? WHERE id=? AND state='queued'",
          ).run(
            e instanceof Problem
              ? e.message
              : "Não foi possível executar. Confira os dados.",
            Date.now(),
            id,
          );
        } catch {
          queue(db, id, 3000);
        }
      }
    }, ms);
    timers.set(id, t);
  }
  function confirm(db: DatabaseSync, a: Actor, body: unknown, cancel: boolean) {
    const { id } = idSchema.parse(body);
    const start = atomic(db, () => {
      const row = db
        .prepare(
          "SELECT * FROM assistant_jobs WHERE id=? AND actor=? AND role=?",
        )
        .get(id, a.id, a.role) as RecordRow | undefined;
      if (!row) throw new Problem(404, "Operação não encontrada.");
      if (cancel) {
        if (row.state === "queued")
          db.prepare(
            "UPDATE assistant_jobs SET state='cancelled',command='{}',message=?,updated=? WHERE id=?",
          ).run(
            "Interrompida. Etapas concluídas foram mantidas.",
            Date.now(),
            id,
          );
        return false;
      }
      if (row.state !== "draft") return false;
      if (row.created < Date.now() - 300000)
        throw new Problem(409, "Confirmação expirada. Solicite novamente.");
      check(a, JSON.parse(row.command));
      const n = db
        .prepare(
          "SELECT count(*) AS n FROM assistant_jobs WHERE actor=? AND state='queued'",
        )
        .get(a.id);
      if (Number(n?.n) >= 5)
        throw new Problem(409, "Aguarde uma das cinco execuções terminar.");
      db.prepare(
        "UPDATE assistant_jobs SET state='queued',updated=? WHERE id=?",
      ).run(Date.now(), id);
      return true;
    });
    if (start) queue(db, id);
    return history(db, a);
  }
  function prune(db: DatabaseSync) {
    db.prepare(
      "DELETE FROM assistant_jobs WHERE (state='draft' AND created<?) OR (state NOT IN ('draft','queued') AND updated<?)",
    ).run(Date.now() - 300000, Date.now() - 30 * 86400000);
  }
  const databases = new Set([
    stores.primary,
    ...users.map((a) => stores.forActor(a)),
  ]);
  for (const db of databases) {
    db.exec(`CREATE TABLE IF NOT EXISTS assistant_jobs(id TEXT PRIMARY KEY,actor TEXT NOT NULL,role TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,command TEXT NOT NULL,label TEXT NOT NULL,message TEXT NOT NULL,link TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS jobs_owner ON assistant_jobs(actor,role,updated DESC);
    CREATE INDEX IF NOT EXISTS jobs_state ON assistant_jobs(state,created);`);
    prune(db);
  }
  for (const db of databases) {
    for (const r of db
      .prepare("SELECT id FROM assistant_jobs WHERE state='queued'")
      .all())
      queue(db, String(r.id));
  }
  const cleanup = setInterval(() => {
    for (const db of databases) {
      try {
        prune(db);
      } catch {
        console.error("Falha na limpeza do histórico do assistente.");
      }
    }
  }, 300000);
  cleanup.unref();
  return {
    prepare,
    history,
    confirm,
    close() {
      clearInterval(cleanup);
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    },
  };
}
