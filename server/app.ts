import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import serve from "@fastify/static";
import { DatabaseSync } from "node:sqlite";
import { createHash, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { z } from "zod";
import { areas, allowed, type Actor, Problem } from "../shared.ts";
import { base, seedBase } from "./base.ts";
import * as sales from "./sales.ts";
import * as lab from "./lab.ts";
import * as wms from "./wms.ts";
import * as tms from "./tms.ts";
import * as fiscal from "./fiscal.ts";
import * as bi from "./bi.ts";
import * as hub from "./hub.ts";
import { localRouter } from "./router.ts";
const modules = { sales, lab, wms, tms, fiscal, bi };
const hash = (s: string) => createHash("sha256").update(s).digest();
export const userSchema = z
  .array(
    z.strictObject({
      id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
      name: z.string().min(1).max(80),
      role: z.enum(["admin", "viewer", "sales", "lab", "fiscal", "wms", "tms"]),
      token: z.string().min(32).max(200),
    }),
  )
  .min(1)
  .refine((users) =>
    ["token", "id"].every(
      (k) =>
        new Set(users.map((u) => u[k as "token" | "id"])).size === users.length,
    ),
  );
type Options = {
  file?: string;
  demo?: boolean;
  fixtures?: boolean;
  users?: (Actor & { token: string })[];
  model?: boolean;
  connectPort?: number;
};
export async function buildApp(o: Options = {}) {
  const demo = o.demo === true,
    users = demo ? [] : userSchema.parse(o.users);
  const app = Fastify({ bodyLimit: 650 * 1024, requestTimeout: 15000 });
  const db = new DatabaseSync(o.file || ":memory:");
  const model = localRouter(o.model === true);
  function atomic<T>(fn: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  db.exec(
    "PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON",
  );
  atomic(() => {
    base(db);
    const profile = demo ? "demo" : o.fixtures ? "sandbox" : "private";
    db.prepare("INSERT OR IGNORE INTO settings VALUES('profile',?)").run(
      profile,
    );
    if (
      db.prepare("SELECT value FROM settings WHERE key='profile'").get()
        ?.value !== profile
    )
      throw Error("Banco de outro ambiente.");
    for (const mod of Object.values(modules)) mod.init(db);
    hub.init(db);
    if (
      (demo || o.fixtures) &&
      db.prepare("INSERT OR IGNORE INTO settings VALUES('seed','1')").run()
        .changes
    ) {
      seedBase(db);
      for (const mod of Object.values(modules)) mod.seed(db);
    }
  });
  app.addHook("onClose", async () => {
    model.close();
    db.close();
  });
  await app.register(rateLimit, {
    max: demo ? 1500 : 300,
    timeWindow: "1 minute",
  });
  app.addHook("onRequest", async (req, p) => {
    p.header("X-Content-Type-Options", "nosniff")
      .header("Cache-Control", "no-store")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
      )
      .header("Referrer-Policy", "no-referrer");
    if (demo && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.host))
      throw new Problem(403, "Host inválido.");
    if (
      req.method === "POST" &&
      (req.headers["sec-fetch-site"] === "cross-site" ||
        (req.headers.origin && new URL(req.headers.origin).host !== req.host))
    )
      throw new Problem(403, "Origem inválida.");
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, _, p) => {
    if (e instanceof Problem)
      return p.code(e.status).send({ message: e.message });
    const code = e instanceof z.ZodError ? 400 : e.statusCode || 500;
    if (code >= 500) console.error(e.name, e.message.slice(0, 150));
    return p
      .code(code)
      .send({
        message:
          code === 429
            ? "Limite de consultas atingido."
            : code === 413
              ? "Arquivo muito grande."
              : code >= 500
                ? "Falha ao executar a operação."
                : "Confira os dados e o formato do arquivo.",
      });
  });
  function actor(key?: string): Actor {
    if (demo) return { id: "demo", name: "Marina Alves", role: "admin" };
    const u = users.find((x) =>
      timingSafeEqual(hash("Bearer " + x.token), hash(key || "")),
    );
    if (!u) throw new Problem(401, "Informe uma chave de acesso válida.");
    return { id: u.id, name: u.name, role: u.role };
  }
  app.get("/health", async () => ({ ok: !!db.prepare("SELECT 1").get() }));
  app.get(
    "/api/session",
    { config: { rateLimit: { max: 25, timeWindow: 60000 } } },
    async (r) => ({ demo, actor: actor(r.headers.authorization) }),
  );
  app.route({
    url: "/api/:area/:route",
    method: ["GET", "POST"],
    handler: async (r) => {
      const a = actor(r.headers.authorization);
      const { area, route } = z
        .object({
          area: z.enum(areas),
          route: z.string().regex(/^[a-z-]{1,32}$/),
        })
        .parse(r.params);
      if (!allowed(a.role, area)) throw new Problem(403, "Área restrita.");
      if (r.method === "GET") {
        const query = z.record(z.string(), z.string()).parse(r.query);
        if (area !== "hub") return modules[area].read(db, a, route, query);
        if (route === "overview") return hub.overview(db, a, query);
        if (route === "services")
          return demo && a.role === "admin" ? hub.services() : [];
        throw new Problem(404, "Consulta desconhecida.");
      }
      if (area === "hub" && route === "ask")
        return hub.ask(db, a, r.body, model, demo);
      if (
        a.role === "viewer" ||
        (area === "sales" && route === "send" && !demo)
      )
        throw new Problem(403, "Ação restrita.");
      if (area === "fiscal" && route === "preview")
        return fiscal.write(db, a, route, r.body);
      const token = z
        .string()
        .regex(/^[A-Za-z0-9_-]{8,100}$/)
        .parse(r.headers["idempotency-key"]);
      const path = area + "/" + route;
      const fp = hash(JSON.stringify(r.body) ?? "").toString("hex");
      const result = atomic(() => {
        const before = db
          .prepare("SELECT * FROM operations WHERE actor=? AND token=?")
          .get(a.id, token);
        if (before) {
          if (before.path !== path || before.fingerprint !== fp)
            throw new Problem(409, "Chave já utilizada em outra operação.");
          return JSON.parse(String(before.result));
        }
        const response = (area === "hub" ? hub : modules[area]).write(
          db,
          a,
          route,
          r.body,
        ) as { id?: number };
        db.prepare(
          "INSERT INTO audit(actor,area,route,ref,at) VALUES(?,?,?,?,?)",
        ).run(a.id, area, route, String(response.id || ""), Date.now());
        db.prepare("INSERT INTO operations VALUES(?,?,?,?,?)").run(
          a.id,
          token,
          path,
          fp,
          JSON.stringify(response),
        );
        return response;
      });
      if (path === "sales/send")
        return hub.dispatch(db, result.id, o.connectPort || 3390);
      return result;
    },
  });
  if (existsSync("dist/index.html"))
    await app.register(serve, { root: resolve("dist") });
  return app;
}
