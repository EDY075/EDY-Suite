import { z } from "zod";
import type { DatabaseSync as DB } from "node:sqlite";
import { base, seedBase } from "./base.ts";
import { modules, atomic, change } from "./domain.ts";
import { jobs } from "./jobs.ts";
import * as hub from "./hub.ts";
import * as ops from "./ops.ts";
import { money, Problem, type Actor, type Area } from "../shared.ts";
import type { Run } from "../scenario.ts";
import type { BatchDetail } from "./batches.ts";

const names = [
  "offline",
  "duplicate",
  "invoice",
  "supply",
  "partial",
  "return",
  "maintenance",
  "conflict",
  "access",
  "assistant",
] as const;
export type CaseId = (typeof names)[number];
export type Proof = {
  key: CaseId;
  steps: string[];
  writes: number;
  result: string;
};
const admin: Actor = { id: "demo", name: "Operação", role: "admin" };
const viewer: Actor = { id: "visitante", name: "Consulta", role: "viewer" };
// Cada ensaio tem uma conexão temporária exclusiva, sem acesso à base da sessão.
export async function runCase(db: DB, input: unknown): Promise<Proof> {
  let queue: ReturnType<typeof jobs> | undefined;
  try {
    const { key } = z.strictObject({ key: z.enum(names) }).parse(input);
    const steps: string[] = [];
    const check = (ok: unknown, text: string) => {
      if (!ok)
        throw new Problem(
          409,
          "Resultado inesperado ao conferir o ensaio. " + text,
        );
      steps.push(text);
    };
    const denied = (fn: () => unknown, status: number, text: string) => {
      try {
        fn();
      } catch (e) {
        if (e instanceof Problem && e.status === status) {
          steps.push(text);
          return;
        }
        throw e;
      }
      throw new Problem(409, "A restrição esperada falhou.");
    };
    base(db);
    atomic(db, () => {
      db.exec(
        "INSERT INTO settings VALUES ('profile','demo'),('tenant','default')",
      );
      for (const m of Object.values(modules)) m.init(db);
      hub.init(db);
      ops.init(db);
      seedBase(db);
      for (const m of Object.values(modules)) m.seed(db);
    });
    const call = (area: Area, route: string, data: unknown, a = admin) =>
      atomic(db, () => change(db, a, area, route, data, true));
    const scalar = (query: string) =>
      Object.values(db.prepare(query).get()!)[0];
    const stock = () => Number(scalar("SELECT stock FROM products WHERE id=1"));
    const order = { id: 1, version: 1 };
    let result = "";
    if (key === "offline" || key === "duplicate") {
      const { id } = call("exchange", "request", {
        company: "01",
        branch: "01",
        cents: 720000,
        supplier: "Oficina Industrial Sul",
        center: "PCP",
      });
      call("exchange", "approve", { id, version: 1 });
      check(
        scalar("SELECT COUNT(*) FROM exchange_queue") === 0,
        "A gestão aprovou R$ 7.200. O valor exige uma segunda decisão.",
      );
      call("exchange", "approve", { id, version: 2 });
      const message = scalar("SELECT id FROM exchange_queue");
      const count = () => scalar("SELECT COUNT(*) FROM exchange_destination");
      const lost = key === "duplicate";
      call("exchange", "deliver", {
        id: message,
        version: 1,
        mode: lost ? "lost" : "offline",
      });
      check(
        count() === (lost ? 1 : 0),
        lost
          ? "O destino gravou a compra, mas a confirmação se perdeu."
          : "O ERP não respondeu. A fila preservou o documento.",
      );
      call("exchange", "deliver", { id: message, version: 2, mode: "normal" });
      check(
        count() === 1 &&
          scalar("SELECT state FROM exchange_queue") === "confirmed",
        "A segunda tentativa confirmou o recibo original.",
      );
      result = "Duas tentativas, uma única compra registrada.";
    } else if (key === "invoice") {
      let run = call("scenario", "start", { variant: "retry" }) as Run;
      for (let i = 0; run.next && i < 20; i++) {
        run = call("scenario", "advance", {
          id: run.id,
          version: run.version,
        }) as Run;
        if (run.events.at(-1)?.failed)
          check(
            !run.receivedCents,
            "A nota com cinco unidades foi recusada. O pedido de quatro ficou sem recebimento.",
          );
      }
      check(
        run.events.some((e) => e.failed) && run.receivedCents === 150000,
        "A equipe corrigiu a nota, liberou a entrega e registrou o pagamento.",
      );
      result = money(run.receivedCents!) + " no caixa após a correção.";
    } else if (key === "supply") {
      db.exec("UPDATE products SET stock=reserved+2 WHERE id=1");
      denied(
        () => call("wms", "reserve", order),
        409,
        "Dois coletores disponíveis para um pedido de quatro. Reserva bloqueada.",
      );
      const version = scalar("SELECT version FROM products WHERE id=1");
      call("wms", "receive", {
        id: 1,
        version,
        qty: 2,
        note: "Entrada do fornecedor",
      });
      call("wms", "reserve", order);
      check(
        scalar("SELECT stock-reserved FROM products WHERE id=1") === 0,
        "A entrada de duas unidades permitiu reservar as quatro.",
      );
      result = "Pedido reservado sem saldo negativo.";
    } else if (key === "partial" || key === "return") {
      const before = stock();
      const { id } = call("batches", "create", {
        customer: "Distribuidora Modelo",
        city: "Curitiba",
        lines: [
          { productId: 1, qty: 3 },
          { productId: 1, qty: 2 },
        ],
      });
      const detail = () =>
        modules.batches.read(db, admin, "detail", {
          id: String(id),
        }) as BatchDetail;
      const first = detail().lines[0].id;
      const act = (area: Area, route: string, version: number, extra = {}) =>
        call(area, route, { id: first, version, ...extra });
      act("wms", "reserve", 1);
      act("wms", "pick", 2);
      act("tms", "ship", 3, {
        carrier: "Rota Sul",
        tracking: "EXP-135",
        days: 2,
      });
      act("tms", "deliver", 4, { proof: "Recebido na loja" });
      check(
        detail().group.status === "Entrega parcial" && stock() === before - 3,
        "Três unidades entregues. A segunda remessa ainda está em aberto.",
      );
      if (key === "return") {
        act("batches", "return", 5, {
          qty: 2,
          reason: "Devolução de duas unidades sem avarias",
        });
        check(
          stock() === before - 1 && detail().group.net === 112500,
          "Duas unidades voltaram ao estoque. O pedido descontou R$ 750.",
        );
        result = "Valor líquido do grupo de R$ 1.125.";
      } else {
        check(
          detail().lines[1].status === "confirmed",
          "A segunda parcela continua disponível para expedição.",
        );
        result = "Três de cinco unidades entregues.";
      }
    } else if (key === "maintenance") {
      const op = (r: string, d: unknown) => call("industry", r, d);
      const started = op(
        "start",
        op("reserve", op("plan", { center: "A", sku: "COL-100", qty: 4 })),
      );
      const stop = op("stop", {
        ...started,
        reason: "Falha no sensor de leitura",
      });
      denied(
        () => op("finish", stop),
        409,
        "O sensor falhou. A linha parou e o sistema impediu o encerramento.",
      );
      const before = stock();
      const inspection = op(
        "finish",
        op("repair", { ...stop, note: "Sensor substituído e calibrado" }),
      );
      op("release", op("inspect", { ...inspection, approved: 3 }));
      check(
        stock() === before + 3,
        "Após o reparo, a qualidade liberou três dos quatro coletores.",
      );
      result = "Três unidades entraram no estoque.";
    } else if (key === "conflict" || key === "access") {
      const restricted = key === "access";
      if (!restricted) call("wms", "reserve", order);
      denied(
        () => call("wms", "reserve", order, restricted ? viewer : admin),
        restricted ? 403 : 409,
        restricted
          ? "O perfil de consulta tentou reservar um pedido e recebeu acesso negado."
          : "O segundo operador tentou usar a versão anterior à reserva.",
      );
      check(
        scalar("SELECT version FROM orders WHERE id=1") ===
          (restricted ? 1 : 2),
        "A versão do documento foi preservada após a recusa.",
      );
      result = restricted
        ? "Nenhuma alteração pelo leitor."
        : "Apenas a primeira reserva foi efetivada.";
    } else {
      queue = jobs(
        {
          primary: db,
          forActor: () => db,
          close: () => {},
          healthy: () => true,
        },
        [admin],
        true,
        (d, a, area, route, body) => change(d, a, area, route, body, true),
      );
      const p = queue.prepare(db, admin, { text: "Reservar PV-00001" });
      if (!p || !("proposal" in p) || !p.proposal)
        throw new Problem(409, "Proposta ausente.");
      check(
        scalar("SELECT status FROM orders WHERE id=1") === "confirmed",
        "O assistente preparou a proposta sem alterar o pedido.",
      );
      queue.confirm(db, admin, { id: p.proposal.id }, false);
      for (
        let i = 0;
        i < 50 && scalar("SELECT state FROM assistant_jobs") === "queued";
        i++
      )
        await new Promise((r) => setTimeout(r, 70));
      check(
        scalar("SELECT state FROM assistant_jobs") === "done" &&
          scalar("SELECT status FROM orders WHERE id=1") === "reserved",
        "Após a confirmação, a fila executou a reserva e registrou a ação.",
      );
      result = "Quatro coletores reservados pelo assistente.";
    }
    return {
      key,
      steps,
      result,
      writes: Number(scalar("SELECT COUNT(*) FROM audit")),
    };
  } finally {
    queue?.close();
    db.close();
  }
}
