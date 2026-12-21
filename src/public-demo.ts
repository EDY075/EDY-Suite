import { runCase } from "../server/cases";
import { control, measure } from "../server/control";
import { publicDb } from "./public-db";
import { base, seedBase } from "../server/base";
import { atomic, modules, change } from "../server/domain";
import * as hub from "../server/hub";
import * as ops from "../server/ops";
import { jobs } from "../server/jobs";
import { type Actor, type Api, areas, Problem } from "../shared";
const actor: Actor = { id: "demo", name: "Marina Alves", role: "admin" };
async function create() {
  const { db, first } = await publicDb();
  atomic(db, () => {
    base(db);
    for (const mod of Object.values(modules)) mod.init(db);
    hub.init(db);
    ops.init(db);
    if (first) {
      db.exec(
        "INSERT INTO settings VALUES ('profile','demo'),('tenant','default')",
      );
      seedBase(db);
      for (const mod of Object.values(modules)) mod.seed(db);
    }
  });
  const queue = jobs(
    { primary: db, forActor: () => db, close: () => {}, healthy: () => true },
    [actor],
    true,
    (db, a, area, route, body) => change(db, a, area, route, body, true),
  );
  const model = { predict: async () => null, close: () => {} };
  const decisions = new Map<string, { signature: string; result: unknown }>();
  const run = async (path: string, data?: unknown, key?: string) => {
    if (path === "/session") return { actor, demo: true, simulation: true };
    if (path === "/hub/services") return [];
    if (path === "/hub/jobs") return queue.history(db, actor);
    if (path === "/hub/prepare")
      return (
        queue.prepare(db, actor, data) ??
        hub.ask(
          db,
          actor,
          { text: (data as { text: string }).text },
          model,
          false,
        )
      );
    if (path === "/hub/ask") return hub.ask(db, actor, data, model, false);
    if (path === "/hub/confirm" || path === "/hub/stop")
      return queue.confirm(db, actor, data, path.endsWith("stop"));
    const url = new URL(path, location.origin);
    const [, name, route] = url.pathname.split("/");
    const area = areas.find((a) => a === name);
    if (!area || (area === "sales" && route === "send"))
      throw new Problem(403, "Indisponível na demonstração pública.");
    const q = Object.fromEntries(url.searchParams);
    if (data === undefined) {
      if (area === "cases" && route === "run")
        return runCase((await publicDb(true)).db, q);
      if (area === "cases") throw new Problem(404, "Ensaio desconhecido.");
      if (area === "ops" && route === "control")
        return control(db, actor, {
          sessions: null,
          mfa: null,
          oidc: false,
          memory: null,
          uptime: null,
          backup: null,
          storage: "tab",
        });
      if (area === "ops") return ops.overview(db, actor, q);
      if (area === "hub") return hub.overview(db, actor, q);
      return modules[area].read(db, actor, route, q);
    }
    if (path === "/fiscal/preview")
      return modules.fiscal.write(db, actor, route, data);
    const signature = JSON.stringify([path, data]);
    const old = key ? decisions.get(key) : undefined;
    if (old) {
      if (old.signature !== signature)
        throw new Problem(409, "Decisão já utilizada.");
      return old.result;
    }
    const result = atomic(db, () => change(db, actor, area, route, data, true));
    if (key) decisions.set(key, { signature, result });
    return result;
  };
  return async (path: string, data?: unknown, key?: string) => {
    const start = performance.now();
    try {
      const value = await run(path, data, key);
      measure(db, performance.now() - start, 200);
      return value;
    } catch (e) {
      measure(
        db,
        performance.now() - start,
        e instanceof Problem
          ? e.status
          : e instanceof Error && e.name === "ZodError"
            ? 400
            : 500,
      );
      throw e;
    }
  };
}
const instance = create();
export const request: Api = async <T>(
  path: string,
  data?: unknown,
  key?: string,
) => {
  try {
    return (await (
      await instance
    )(path, data, key)) as T;
  } catch (e) {
    if (e instanceof Problem) throw e;
    if (e instanceof Error && e.name === "ZodError")
      throw Error("Confira os dados e o formato do arquivo.");
    console.error(e);
    throw Error("Falha na simulação. Reabra a demonstração em uma nova aba.");
  }
};
