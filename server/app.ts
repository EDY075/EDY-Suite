import { DatabaseSync } from "node:sqlite";
import { runCase } from "./cases.ts";
import { change } from "./domain.ts";
import { jobs } from "./jobs.ts";
import type { Area } from "../shared.ts";
import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import serve from "@fastify/static";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { isIP } from "node:net";
import { control } from "./control.ts";
import { existsSync, readdirSync, statSync } from "node:fs";
import { identity, type OidcOptions, type IdentityUser } from "./identity.ts";
import { modules, openStores, atomic } from "./tenants.ts";
import * as ops from "./ops.ts";
import { z } from "zod";
import { areas, allowed, type Actor, Problem } from "../shared.ts";
import * as fiscal from "./fiscal.ts";
import * as hub from "./hub.ts";
import { localRouter } from "./router.ts";
const hash = (s: string) => createHash("sha256").update(s).digest();
export const userSchema = z
  .array(
    z
      .strictObject({
        id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
        name: z.string().min(1).max(80),
        role: z.enum([
          "admin",
          "viewer",
          "manager",
          "finance",
          "sales",
          "lab",
          "fiscal",
          "wms",
          "tms",
        ]),
        token: z.string().min(32).max(200).optional(),
        tenant: z
          .string()
          .regex(/^[a-z][a-z0-9-]{0,39}$/)
          .refine((v) => v !== "default")
          .optional(),
        totp: z
          .string()
          .regex(/^[A-Z2-7]{32}$/)
          .optional(),
        oidc: z
          .strictObject({ issuer: z.url(), sub: z.string().min(1).max(255) })
          .optional(),
      })
      .refine((u) => (u.oidc ? !u.token && !u.totp : Boolean(u.token))),
  )
  .min(1)
  .refine((list) => {
    const ids = list.map((u) => u.id);
    const keys = list.flatMap((u) => (u.token ? [u.token] : []));
    const codes = list.flatMap((u) => (u.totp ? [u.totp] : []));
    return [ids, keys, codes].every((arr) => new Set(arr).size === arr.length);
  });
type Options = {
  file?: string;
  demo?: boolean;
  fixtures?: boolean;
  users?: IdentityUser[];
  model?: boolean;
  connectPort?: number;
  origin?: string;
  proxy?: string;
  enforceMfa?: boolean;
  oidc?: OidcOptions;
  events?: boolean;
};
export async function buildApp(o: Options = {}) {
  const demo = o.demo === true;
  const users: IdentityUser[] = demo ? [] : userSchema.parse(o.users);
  if (o.origin) {
    const u = new URL(o.origin);
    if (
      demo ||
      u.protocol !== "https:" ||
      u.origin !== o.origin ||
      (o.oidc && new URL(o.oidc.redirectUri).origin !== u.origin)
    )
      throw Error("Origem segura inválida.");
  }
  if (o.oidc && !o.origin) throw Error("OIDC exige EDY_ORIGIN.");
  if ((o.enforceMfa || o.origin) && users.some((u) => !u.oidc && !u.totp))
    throw Error("O ambiente exige segundo fator em todas as contas.");
  if (o.proxy && (!o.origin || !isIP(o.proxy))) throw Error("Proxy inválido.");
  const app = Fastify({ bodyLimit: 650 * 1024, requestTimeout: 15000 });
  const stores = openStores(
    o.file || ":memory:",
    users,
    demo ? "demo" : o.fixtures ? "sandbox" : "private",
  );
  const execute = (
    db: import("node:sqlite").DatabaseSync,
    a: Actor,
    area: Area,
    route: string,
    body: unknown,
  ) => change(db, a, area, route, body, demo || !!o.fixtures);
  const demoUser: Actor = { id: "demo", name: "Marina Alves", role: "admin" };
  let assistant: ReturnType<typeof jobs>;
  const model = localRouter(o.model === true);
  app.addHook("onClose", async () => {
    assistant?.close();
    model.close();
    stores.close();
  });
  await app.register(rateLimit, {
    keyGenerator(req) {
      const client = req.headers["x-real-ip"];
      if (
        o.proxy &&
        req.ip === o.proxy &&
        typeof client === "string" &&
        isIP(client)
      )
        return client;
      return req.ip;
    },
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
    p.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    const local = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.host);
    if (o.origin) {
      if (
        req.host !== new URL(o.origin).host &&
        !(req.url === "/health" && local)
      )
        throw new Problem(403, "Host inválido.");
      p.header("Strict-Transport-Security", "max-age=31536000");
    } else if (!local) throw new Problem(403, "Host inválido.");
    const expected = o.origin || "http://" + req.host;
    if (
      req.method === "POST" &&
      (req.headers["sec-fetch-site"] === "cross-site" ||
        (req.headers.origin !== undefined && req.headers.origin !== expected) ||
        (req.headers.cookie &&
          !req.headers.origin &&
          req.headers["sec-fetch-site"] !== "same-origin"))
    )
      throw new Problem(403, "Origem inválida.");
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, _, p) => {
    if (e instanceof Problem)
      return p.code(e.status).send({ message: e.message });
    const code = e instanceof z.ZodError ? 400 : e.statusCode || 500;
    if (code >= 500) console.error("Erro interno", e.name);
    return p.code(code).send({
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
  const mark = ops.observe(app, !!o.events);
  let auth: ReturnType<typeof identity> | undefined;
  try {
    if (!demo)
      auth = identity(app, {
        db: stores.primary,
        users,
        oidc: o.oidc,
        secure: !!o.origin,
        onActor: (r, a) => mark(r, stores.forActor(a), a),
      });
    assistant = jobs(
      stores,
      demo
        ? [demoUser]
        : users.map(({ id, name, role, tenant }) => ({
            id,
            name,
            role,
            tenant,
          })),
      demo || !!o.fixtures,
      execute,
    );
  } catch (e) {
    stores.close();
    throw e;
  }
  function actor(r: import("fastify").FastifyRequest): Actor {
    const a: Actor = auth ? auth.actor(r) : demoUser;
    if (
      r.headers["x-edy-actor"] !== undefined &&
      r.headers["x-edy-actor"] !== a.id
    )
      throw new Problem(401, "A conta ativa mudou. Atualize a tela.");
    mark(r, stores.forActor(a), a);
    return a;
  }
  app.get("/health", async () => ({ ok: stores.healthy() }));
  app.get("/metrics", async (r, p) => {
    const a = actor(r);
    if (a.role !== "admin")
      throw new Problem(403, "Perfil de administração necessário.");
    return p
      .type("text/plain; version=0.0.4; charset=utf-8")
      .send(ops.prometheus(stores.forActor(a)));
  });
  app.get(
    "/api/session",
    { config: { rateLimit: { max: 60, timeWindow: 60000 } } },
    async (r) => ({ demo, simulation: demo || !!o.fixtures, actor: actor(r) }),
  );
  app.route({
    url: "/api/:area/:route",
    method: ["GET", "POST"],
    handler: async (r) => {
      const a = actor(r);
      const db = stores.forActor(a);
      const { area, route } = z
        .object({
          area: z.enum(areas),
          route: z.string().regex(/^[a-z-]{1,32}$/),
        })
        .parse(r.params);
      if (
        !allowed(a.role, area) ||
        ((area === "scenario" || area === "cases") && !demo && !o.fixtures)
      )
        throw new Problem(403, "Área restrita.");
      if (r.method === "GET") {
        const query = z.record(z.string(), z.string()).parse(r.query);
        if (area === "cases") {
          if (route !== "run") throw new Problem(404, "Ensaio desconhecido.");
          return runCase(new DatabaseSync(":memory:"), query);
        }
        if (area === "ops") {
          if (route === "overview") return ops.overview(db, a, query);
          if (route === "control") {
            let backup: number | null = null;
            if (
              !a.tenant &&
              o.file &&
              o.file !== ":memory:" &&
              !users.some((u) => u.tenant) &&
              existsSync("data/backups") &&
              [resolve("data/suite.db"), resolve("data/demo.db")].includes(
                resolve(o.file),
              )
            ) {
              const prefix = demo
                ? "demo-"
                : o.fixtures
                  ? "sandbox-"
                  : "private-";
              const latest = readdirSync("data/backups", {
                withFileTypes: true,
              })
                .filter(
                  (f) =>
                    f.isFile() &&
                    f.name.startsWith(prefix) &&
                    f.name.endsWith(".db"),
                )
                .map((f) => f.name)
                .sort()
                .at(-1);
              if (latest)
                try {
                  backup = statSync(resolve("data/backups", latest)).mtimeMs;
                } catch {}
            }
            return control(db, a, {
              sessions: auth?.active(a.tenant) ?? null,
              mfa: demo ? null : !!(o.enforceMfa || o.origin),
              oidc: !!o.oidc,
              memory: process.memoryUsage().rss,
              uptime: Math.floor(process.uptime()),
              backup,
              storage: o.file && o.file !== ":memory:" ? "sqlite" : "memory",
            });
          }
          throw new Problem(404, "Consulta desconhecida.");
        }
        if (area !== "hub") return modules[area].read(db, a, route, query);
        if (route === "jobs") return assistant.history(db, a);
        if (route === "overview") return hub.overview(db, a, query);
        if (route === "services")
          return demo && a.role === "admin" ? hub.services() : [];
        throw new Problem(404, "Consulta desconhecida.");
      }
      if (area === "ops") throw new Problem(403, "Área de leitura.");
      if (area === "hub" && route === "prepare") {
        const proposal = assistant.prepare(db, a, r.body);
        if (proposal) return proposal;
        return hub.ask(
          db,
          a,
          { text: (r.body as { text: string }).text },
          model,
          demo,
        );
      }
      if (area === "hub" && (route === "confirm" || route === "stop"))
        return assistant.confirm(db, a, r.body, route === "stop");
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
      const result = atomic(db, () => {
        const before = db
          .prepare("SELECT * FROM operations WHERE actor=? AND token=?")
          .get(a.id, token);
        if (before) {
          if (before.path !== path || before.fingerprint !== fp)
            throw new Problem(409, "Chave já utilizada em outra operação.");
          return JSON.parse(String(before.result));
        }
        const response = execute(db, a, area, route, r.body);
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
