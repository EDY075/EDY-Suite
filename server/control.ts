import type { DatabaseSync as DB } from "node:sqlite";
import { Problem, type Actor } from "../shared.ts";
type Sample = { ms: number; status: number };
const samples = new WeakMap<DB, Sample[]>();
export function measure(db: DB, ms: number, status: number) {
  const values = samples.get(db) ?? [];
  values.push({ ms, status });
  if (values.length > 256) values.shift();
  samples.set(db, values);
}
export type Runtime = {
  sessions: { count: number; accounts: number } | null;
  mfa: boolean | null;
  oidc: boolean;
  memory: number | null;
  uptime: number | null;
  backup: number | null;
  storage: "tab" | "memory" | "sqlite";
};
export function control(db: DB, actor: Actor, runtime: Runtime) {
  if (actor.role !== "admin")
    throw new Problem(403, "Acesso administrativo necessário.");
  const values = samples.get(db) ?? [];
  const ordered = values.map((s) => s.ms).sort((a, b) => a - b);
  const p95 = ordered[Math.ceil(values.length * 0.95) - 1];
  const now = Date.now();
  const count = (query: string, ...args: number[]) =>
    Number(db.prepare(query).get(...args)?.n ?? 0);
  const incidents = db
    .prepare(
      `SELECT ref,state,attempts,at FROM exchange_queue WHERE state IN ('offline','unknown') ORDER BY at DESC LIMIT 12`,
    )
    .all() as { ref: string; state: string; attempts: number; at: number }[];
  const active = count(
    "SELECT count(*) n FROM assistant_jobs WHERE state='queued'",
  );
  const review = count(
    "SELECT count(*) n FROM assistant_jobs WHERE state IN ('review','error')",
  );
  const age = now - 86400000;
  const history = db
    .prepare(
      `SELECT state,count(*) n FROM assistant_jobs WHERE updated>=? AND state<>'draft' GROUP BY state ORDER BY state`,
    )
    .all(age) as { state: string; n: number }[];
  return {
    runtime,
    version: "1.0.0-rc.1",
    at: now,
    samples: values.length,
    p95: p95 === undefined ? null : Math.round(p95 * 100) / 100,
    errors: values.filter((s) => s.status >= 500).length,
    active,
    review,
    history,
    incidents,
    failedAuth: count(
      "SELECT count(*) n FROM ops_events WHERE at>=? AND status IN (401,403)",
      age,
    ),
    late: count(
      "SELECT count(*) n FROM flow_requests WHERE state IN ('manager','finance') AND due<?",
      now,
    ),
    confirmed: count(
      "SELECT count(*) n FROM exchange_queue WHERE state='confirmed'",
    ),
    pending: count(
      "SELECT count(*) n FROM exchange_queue WHERE state<>'confirmed'",
    ),
    approvals: count(
      "SELECT count(*) n FROM flow_requests WHERE state='approved'",
    ),
    compliance: count(
      "SELECT count(*) n FROM flow_requests WHERE state='approved' AND manager=owner",
    ),
    engine: String(
      db.prepare("SELECT sqlite_version() AS version").get()?.version,
    ),
    pageBytes: count(
      "SELECT page_count*page_size AS n FROM pragma_page_count(),pragma_page_size()",
    ),
  };
}
export type Control = ReturnType<typeof control>;
