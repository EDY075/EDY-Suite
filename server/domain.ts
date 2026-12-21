import type { DatabaseSync } from "node:sqlite";
import * as industry from "./industry.ts";
import * as exchange from "./exchange.ts";

import * as sales from "./sales.ts";
import * as lab from "./lab.ts";
import * as wms from "./wms.ts";
import * as tms from "./tms.ts";
import * as fiscal from "./fiscal.ts";
import * as bi from "./bi.ts";
import * as hub from "./hub.ts";
import * as batches from "./batches.ts";
import * as scenario from "./scenario.ts";
import * as ops from "./ops.ts";
import { Problem, allowed, type Area, type Actor } from "../shared.ts";
export const modules = {
  sales,
  lab,
  wms,
  tms,
  fiscal,
  bi,
  batches,
  scenario,
  industry,
  exchange,
};
export function atomic<T>(db: DatabaseSync, fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const answer = fn();
    db.exec("COMMIT");
    return answer;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function change(
  db: import("node:sqlite").DatabaseSync,
  a: Actor,
  area: Area,
  route: string,
  body: unknown,
  simulation: boolean,
) {
  if (
    area === "ops" ||
    area === "cases" ||
    a.role === "viewer" ||
    !allowed(a.role, area) ||
    (area === "scenario" && !simulation)
  )
    throw new Problem(403, "Ação restrita.");
  const path = area + "/" + route;
  if (simulation) protectScenario(db, path, body);
  const response = (area === "hub" ? hub : modules[area]).write(
    db,
    a,
    route,
    body,
  ) as { id?: number };
  db.prepare(
    "INSERT INTO audit(actor,area,route,ref,at) VALUES(?,?,?,?,?)",
  ).run(a.id, area, route, String(response.id || ""), Date.now());

  return response;
}
// O percurso aplica as alterações pelos próprios serviços de domínio.
const managedOrders = new Set([
  "sales/cancel",
  "sales/send",
  "wms/reserve",
  "wms/pick",
  "wms/release",
  "tms/ship",
  "tms/event",
  "tms/deliver",
  "lab/simulate",
  "lab/map",
]);
function protectScenario(
  db: import("node:sqlite").DatabaseSync,
  path: string,
  input: unknown,
) {
  if (!input || typeof input !== "object") return;
  const data = input as { id?: unknown; orderId?: unknown };
  const id = typeof data.id === "number" ? data.id : null;
  const order = managedOrders.has(path)
    ? id
    : (path === "fiscal/import" || path === "fiscal/review") &&
        typeof data.orderId === "number"
      ? data.orderId
      : null;
  const note = path === "fiscal/review" ? id : null;
  const task = path === "hub/finish" ? id : null;
  if (order === null && note === null && task === null) return;
  const match = db
    .prepare(
      "SELECT id FROM scenario_runs WHERE (orderId=? OR noteId=? OR taskId=?) AND (next IS NOT NULL OR ?='sales/send') LIMIT 1",
    )
    .get(order, note, task, path);
  if (match)
    throw new Problem(
      409,
      path === "sales/send"
        ? "O envio deste pedido é feito no percurso do Ecossistema."
        : "Continue pelo percurso " +
            match.id +
            " em Ecossistema para manter o pedido sincronizado.",
    );
}
