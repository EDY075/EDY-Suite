import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as oidcClient from "openid-client";
import { verifySync } from "otplib";
import { z } from "zod";
import { Problem, type Actor } from "../shared.ts";

const endpoint = z.url({ protocol: /^https$/ }).refine((v) => {
  const url = new URL(v);
  return !url.username && !url.password && !url.search && !url.hash;
});
export const oidcSchema = z.strictObject({
  issuer: endpoint,
  clientId: z.string().min(1).max(255),
  clientSecret: z.string().min(1).max(4096),
  redirectUri: endpoint.refine(
    (v) => new URL(v).pathname === "/api/auth/callback",
  ),
  acr: z
    .array(z.string().min(1).max(256).regex(/^\S+$/))
    .min(1)
    .max(16)
    .optional(),
});
export type OidcOptions = z.infer<typeof oidcSchema>;
export type IdentityUser = Actor & {
  token?: string;
  totp?: string;
  oidc?: { issuer: string; sub: string };
};
type Options = {
  users: IdentityUser[];
  oidc?: OidcOptions;
  onActor?: (r: FastifyRequest, a: Actor) => void;
  secure: boolean;
  db: DatabaseSync;
};
type Session = { actor: Actor; expires: number; idle: number };
type Flow = { state: string; nonce: string; verifier: string; expires: number };
const minute = 60000;
const absolute = 30 * minute,
  idle = 15 * minute,
  pending = 5 * minute;
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest();
const invalid = () =>
  new Problem(
    401,
    "Confira a chave e, quando aplicável, o código de verificação.",
  );
const login = z.strictObject({
  token: z.string().min(32).max(200),
  code: z
    .string()
    .regex(/^[0-9]{6}$/)
    .optional(),
});

function publicActor(user: IdentityUser): Actor {
  const { id, name, role, tenant } = user;
  return { id, name, role, ...(tenant ? { tenant } : {}) };
}
function readCookie(r: FastifyRequest, name: string) {
  const parts =
    r.headers.cookie
      ?.split(";")
      .map((v) => v.trim())
      .filter((v) => v.startsWith(name + "=")) || [];
  return parts.length === 1 ? parts[0].slice(name.length + 1) : "";
}

export function identity(
  app: FastifyInstance,
  { users, db, oidc, secure, onActor }: Options,
) {
  const provider = oidc ? oidcSchema.parse(oidc) : undefined;
  if (provider && !secure) throw Error("OIDC exige HTTPS e cookies seguros.");
  const seen = new Set<string>();
  for (const u of users) {
    if (u.oidc) {
      if (
        u.token ||
        u.totp ||
        !provider ||
        u.oidc.issuer !== provider.issuer ||
        !u.oidc.sub ||
        seen.has(u.oidc.sub)
      )
        throw Error("Revise o mapeamento das identidades corporativas.");
      seen.add(u.oidc.sub);
    } else if (
      !u.token ||
      (u.totp !== undefined && !/^[A-Z2-7]{32}$/.test(u.totp))
    )
      throw Error("Revise as credenciais das contas locais.");
  }
  const local = users.flatMap((user) =>
    user.token ? [{ user, key: digest(user.token) }] : [],
  );
  const find = (token: string) => {
    const key = digest(token);
    return local.find((row) => timingSafeEqual(row.key, key))?.user;
  };
  db.exec(
    "CREATE TABLE IF NOT EXISTS identity_totp(actor TEXT PRIMARY KEY,step INTEGER NOT NULL)",
  );
  const consume = db.prepare(
    "INSERT INTO identity_totp(actor,step) VALUES(?,?) ON CONFLICT(actor) DO UPDATE SET step=excluded.step WHERE identity_totp.step<excluded.step",
  );
  const sessions = new Map<string, Session>(),
    flows = new Map<string, Flow>();
  const sessionName = secure ? "__Host-edy_session" : "edy_session",
    flowName = "__Host-edy_oidc";
  function cookie(p: FastifyReply, name: string, id: string, age: number) {
    p.header(
      "Set-Cookie",
      name +
        "=" +
        id +
        "; Path=/; HttpOnly; SameSite=" +
        (name === flowName ? "Lax" : "Strict") +
        "; Max-Age=" +
        Math.floor(age / 1000) +
        (secure ? "; Secure" : ""),
    );
  }
  function prune() {
    const now = Date.now();
    for (const [key, s] of sessions)
      if (now >= Math.min(s.idle, s.expires)) sessions.delete(key);
    for (const [key, s] of flows) if (now >= s.expires) flows.delete(key);
  }
  const timer = setInterval(prune, minute);
  timer.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    sessions.clear();
    flows.clear();
  });
  function issue(r: FastifyRequest, p: FastifyReply, user: IdentityUser) {
    prune();
    sessions.delete(readCookie(r, sessionName));
    if (sessions.size >= 2048)
      throw new Problem(503, "Limite de sessões. Tente novamente mais tarde.");
    const id = random(),
      now = Date.now(),
      actor = publicActor(user);
    sessions.set(id, { actor, expires: now + absolute, idle: now + idle });
    onActor?.(r, actor);
    cookie(p, sessionName, id, absolute);
    return { actor };
  }
  function actor(r: FastifyRequest): Actor {
    const auth = r.headers.authorization;
    if (auth !== undefined) {
      const user = auth.startsWith("Bearer ") ? find(auth.slice(7)) : undefined;
      if (!user || user.totp || user.oidc) throw invalid();
      return publicActor(user);
    }
    const key = readCookie(r, sessionName),
      s = sessions.get(key),
      now = Date.now();
    if (!s || now >= Math.min(s.expires, s.idle)) {
      sessions.delete(key);
      throw new Problem(401, "Informe uma chave de acesso válida.");
    }
    s.idle = now + idle;
    return s.actor;
  }
  const limited = {
    config: { rateLimit: { max: 12, timeWindow: minute } },
    bodyLimit: 2048,
  };
  app.get("/api/auth/options", async () => ({
    oidc: !!provider,
    totp: users.some((u) => !!u.totp),
  }));
  app.post("/api/auth/login", limited, async (r, p) => {
    const parsed = login.safeParse(r.body);
    if (!parsed.success) throw invalid();
    const { token, code } = parsed.data;
    const user = find(token);
    if (!user) throw invalid();
    if (user.totp) {
      if (!code) throw invalid();
      const checked = verifySync({
        secret: user.totp,
        token: code,
        period: 30,
        digits: 6,
        epochTolerance: [5, 0],
      });
      if (
        !checked.valid ||
        !("timeStep" in checked) ||
        !consume.run(user.id, checked.timeStep).changes
      )
        throw invalid();
    }
    return issue(r, p, user);
  });
  app.post("/api/auth/logout", { bodyLimit: 2048 }, async (r, p) => {
    const key = readCookie(r, sessionName);
    const current = sessions.get(key);
    if (current) {
      const expected = r.headers["x-edy-actor"];
      if (expected !== undefined && expected !== current.actor.id)
        throw new Problem(401, "A conta ativa mudou.");
      onActor?.(r, current.actor);
    }
    sessions.delete(key);
    flows.delete(readCookie(r, flowName));
    cookie(p, sessionName, "", 0);
    if (provider) cookie(p, flowName, "", 0);
    return { ok: true };
  });
  if (provider) {
    const config = provider;
    let loading: Promise<oidcClient.Configuration> | undefined;
    function client() {
      return (loading ??= oidcClient
        .discovery(
          new URL(config.issuer),
          config.clientId,
          config.clientSecret,
          undefined,
          { timeout: 8, execute: [oidcClient.enableNonRepudiationChecks] },
        )
        .then((c) => {
          const { issuer, authorization_endpoint, token_endpoint, jwks_uri } =
            c.serverMetadata();
          if (
            issuer !== config.issuer ||
            ![authorization_endpoint, token_endpoint, jwks_uri].every(
              (v) => v && new URL(v).protocol === "https:",
            )
          )
            throw Error("Metadados inválidos.");
          return c;
        })
        .catch((e) => {
          loading = undefined;
          throw e;
        }));
    }
    app.get("/api/auth/start", limited, async (r, p) => {
      try {
        const c = await client();
        const state = oidcClient.randomState(),
          nonce = oidcClient.randomNonce(),
          verifier = oidcClient.randomPKCECodeVerifier();
        const url = oidcClient.buildAuthorizationUrl(c, {
          redirect_uri: config.redirectUri,
          scope: "openid",
          response_type: "code",
          state,
          nonce,
          code_challenge_method: "S256",
          code_challenge: await oidcClient.calculatePKCECodeChallenge(verifier),
          ...(config.acr ? { acr_values: config.acr.join(" ") } : {}),
        });
        prune();
        flows.delete(readCookie(r, flowName));
        if (flows.size >= 256) throw Error();
        const id = random();
        flows.set(id, {
          state,
          nonce,
          verifier,
          expires: Date.now() + pending,
        });
        cookie(p, flowName, id, pending);
        return p.redirect(url.href);
      } catch {
        return p.redirect("/?auth=unavailable");
      }
    });
    app.get("/api/auth/callback", limited, async (r, p) => {
      const id = readCookie(r, flowName),
        flow = flows.get(id);
      flows.delete(id);
      cookie(p, flowName, "", 0);
      try {
        if (!flow || flow.expires <= Date.now()) throw invalid();
        const callback = new URL(config.redirectUri);
        callback.search = new URL(r.url, callback.origin).search;
        const tokens = await oidcClient.authorizationCodeGrant(
          await client(),
          callback,
          {
            expectedState: flow.state,
            expectedNonce: flow.nonce,
            pkceCodeVerifier: flow.verifier,
            idTokenExpected: true,
          },
        );
        const claims = tokens.claims();
        if (
          !claims ||
          claims.iss !== config.issuer ||
          !(
            (Array.isArray(claims.amr) && claims.amr.includes("mfa")) ||
            (typeof claims.acr === "string" && config.acr?.includes(claims.acr))
          )
        )
          throw invalid();
        const user = users.find(
          (u) => u.oidc?.issuer === claims.iss && u.oidc.sub === claims.sub,
        );
        if (!user) throw invalid();
        issue(r, p, user);
        return p.redirect("/?auth=ready");
      } catch {
        return p.redirect("/?auth=denied");
      }
    });
  }
  function active(tenant?: string) {
    prune();
    const matching = Array.from(sessions.values()).filter(
      (s) => s.actor.tenant === tenant,
    );
    return {
      count: matching.length,
      accounts: new Set(matching.map((s) => s.actor.id)).size,
    };
  }
  return { actor, active };
}
