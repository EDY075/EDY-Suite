import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createHash, generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { generateSecret, generateSync } from "otplib";
import Fastify from "fastify";
import { Problem } from "../shared.ts";
import {
  identity,
  oidcSchema,
  type IdentityUser,
  type OidcOptions,
} from "../server/identity.ts";

function fixture(db: DatabaseSync, users: IdentityUser[], oidc?: OidcOptions) {
  const app = Fastify();
  const auth = identity(app, { users, db, oidc, secure: true });
  app.get("/session", async (r) => auth.actor(r));
  app.setErrorHandler((e, _, p) =>
    p.code(e instanceof Problem ? e.status : 500).send(),
  );
  return app;
}
const identifier = {
  id: "ana",
  name: "Ana",
  tenant: "filial1",
  role: "viewer" as const,
};
const loginPath = "/api/auth/login";
test("Sessão · TOTP, proteção persistente contra repetição e logout local", async (t) => {
  const db = new DatabaseSync(":memory:");
  const token = randomUUID(),
    totp = generateSecret();
  const users = [{ ...identifier, token, totp }];
  const app = fixture(db, users);
  t.after(async () => {
    await app.close();
    db.close();
  });
  const login = (code?: string) =>
    app.inject({
      method: "POST",
      url: loginPath,
      payload: { token, ...(code ? { code } : {}) },
    });
  assert.equal(
    (
      await app.inject({
        url: "/session",
        headers: { authorization: "Bearer " + token },
      })
    ).statusCode,
    401,
  );
  assert.equal((await login()).statusCode, 401);
  assert.equal((await login("123")).statusCode, 401);
  const code = generateSync({ secret: totp });
  const pair = await Promise.all([login(code), login(code)]);
  assert.deepEqual(pair.map((r) => r.statusCode).sort(), [200, 401]);
  const r = pair.find((v) => v.statusCode === 200)!;
  assert.deepEqual(r.json(), { actor: identifier });
  const value = String(r.headers["set-cookie"]);
  assert.ok(
    value.startsWith("__Host-edy_session=") &&
      value.includes("HttpOnly") &&
      value.includes("SameSite=Strict") &&
      value.includes("Secure"),
  );
  const headers = { cookie: value.split(";")[0] };
  assert.deepEqual(
    (await app.inject({ url: "/session", headers })).json(),
    identifier,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/auth/logout",
        headers,
        payload: {},
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await app.inject({ url: "/session", headers })).statusCode,
    401,
  );
  await app.close();
  const next = fixture(db, users);
  try {
    assert.equal(
      (
        await next.inject({
          method: "POST",
          url: loginPath,
          payload: { token, code },
        })
      ).statusCode,
      401,
    );
  } finally {
    await next.close();
  }
});
test("Sessão · rotação ao entrar, Bearer simples, expiração por inatividade e duração máxima", async (t) => {
  const db = new DatabaseSync(":memory:");
  const token = randomUUID();
  const app = fixture(db, [{ ...identifier, token }]);
  t.after(async () => {
    await app.close();
    db.close();
  });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const login = async (cookie = "") => {
    const r = await app.inject({
      method: "POST",
      url: loginPath,
      headers: { cookie },
      payload: { token },
    });
    assert.equal(r.statusCode, 200);
    return String(r.headers["set-cookie"]).split(";")[0];
  };
  const status = async (cookie: string) =>
    (await app.inject({ url: "/session", headers: { cookie } })).statusCode;
  assert.equal(
    (
      await app.inject({
        url: "/session",
        headers: { authorization: "Bearer " + token },
      })
    ).statusCode,
    200,
  );
  const old = await login(),
    fresh = await login(old);
  assert.equal(await status(old), 401);
  assert.equal(await status(fresh), 200);
  now += 15 * 60000;
  assert.equal(await status(fresh), 401);
  const current = await login();
  for (const expected of [200, 200, 401]) {
    now += 10 * 60000;
    assert.equal(await status(current), expected);
  }
});
test("Identidade · configuração corporativa exige HTTPS e conta sem credencial local", () => {
  assert.equal(
    oidcSchema.safeParse({
      issuer: "http://local.invalid",
      clientId: "edy",
      clientSecret: randomUUID(),
      redirectUri: "https://suite.invalid/api/auth/callback",
    }).success,
    false,
  );
  const db = new DatabaseSync(":memory:");
  try {
    const oidc = {
      issuer: "https://local.invalid",
      clientId: "edy",
      clientSecret: randomUUID(),
      redirectUri: "https://suite.invalid/api/auth/callback",
    };
    const user = { ...identifier, oidc: { issuer: oidc.issuer, sub: "id-1" } };
    assert.throws(
      () => fixture(db, [{ ...user, token: randomUUID() }], oidc),
      /identidades corporativas/,
    );
    assert.throws(
      () => identity(Fastify(), { users: [user], db, oidc, secure: false }),
      /HTTPS/,
    );
  } finally {
    db.close();
  }
});

test("OIDC · emissor local simulado, vínculo com navegador, PKCE, nonce, MFA e identidade permitida", async (t) => {
  const issuer = "https://identity.invalid",
    clientId = "suite",
    redirectUri = "https://suite.invalid/api/auth/callback";
  const db = new DatabaseSync(":memory:");
  const app = fixture(db, [{ ...identifier, oidc: { issuer, sub: "id-1" } }], {
    issuer,
    clientId,
    clientSecret: randomUUID(),
    redirectUri,
    acr: ["urn:edy:strong"],
  });
  t.after(async () => {
    await app.close();
    db.close();
  });
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = pair.publicKey.export({ format: "jwk" });
  const encoded = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  let nonce = "",
    challenge = "",
    verified = false;
  let extras: Record<string, unknown> = {};
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL, init: RequestInit = {}) => {
      const target = String(input);
      if (target === issuer + "/.well-known/openid-configuration")
        return Response.json({
          issuer,
          authorization_endpoint: issuer + "/authorize",
          token_endpoint: issuer + "/token",
          jwks_uri: issuer + "/keys",
          id_token_signing_alg_values_supported: ["RS256"],
          code_challenge_methods_supported: ["S256"],
        });
      if (target === issuer + "/keys")
        return Response.json({
          keys: [{ ...jwk, kid: "test", alg: "RS256", use: "sig" }],
        });
      if (target !== issuer + "/token") throw Error("Destino inesperado.");
      const body = new URLSearchParams(String(init.body));
      verified =
        body.get("redirect_uri") === redirectUri &&
        createHash("sha256")
          .update(body.get("code_verifier") || "")
          .digest("base64url") === challenge;
      const now = Math.floor(Date.now() / 1000);
      const content =
        encoded({ alg: "RS256", kid: "test" }) +
        "." +
        encoded({
          iss: issuer,
          aud: clientId,
          sub: "id-1",
          iat: now,
          exp: now + 60,
          nonce,
          ...extras,
        });
      const id_token =
        content +
        "." +
        sign("sha256", Buffer.from(content), pair.privateKey).toString(
          "base64url",
        );
      return Response.json({
        access_token: randomUUID(),
        token_type: "Bearer",
        id_token,
      });
    },
  );
  async function start() {
    const res = await app.inject("/api/auth/start");
    assert.ok(res.headers.location?.startsWith(issuer + "/authorize?"));
    const query = new URL(res.headers.location!).searchParams;
    assert.equal(query.get("code_challenge_method"), "S256");
    nonce = query.get("nonce")!;
    challenge = query.get("code_challenge")!;
    assert.ok(nonce && challenge);
    const url = "/api/auth/callback?code=test&state=" + query.get("state");
    const cookie = String(res.headers["set-cookie"]).split(";")[0];
    return (state = url, headers = { cookie }) =>
      app.inject({ url: state, headers });
  }
  const first = await start();
  assert.equal(
    (await first(undefined, { cookie: "" })).headers.location,
    "/?auth=denied",
  );
  assert.equal((await first()).headers.location, "/?auth=denied");
  assert.equal(verified, true);
  extras = { amr: ["mfa"] };
  const wrongState = await start();
  assert.equal(
    (await wrongState("/api/auth/callback?code=x&state=wrong")).headers
      .location,
    "/?auth=denied",
  );
  extras = { amr: ["mfa"], nonce: randomUUID() };
  assert.equal((await (await start())()).headers.location, "/?auth=denied");
  extras = { amr: ["mfa"], sub: "desconhecido" };
  assert.equal((await (await start())()).headers.location, "/?auth=denied");
  extras = { amr: ["mfa"], iss: "https://other.invalid" };
  assert.equal((await (await start())()).headers.location, "/?auth=denied");
  for (const mfa of [{ amr: ["mfa"] }, { acr: "urn:edy:strong" }]) {
    extras = mfa;
    const callback = await start();
    const result = await callback();
    assert.equal(result.headers.location, "/?auth=ready");
    const session = result.cookies.find((c) => c.name === "__Host-edy_session");
    assert.ok(session);
    assert.deepEqual(
      (
        await app.inject({
          url: "/session",
          cookies: { [session.name]: session.value },
        })
      ).json(),
      identifier,
    );
    assert.equal((await callback()).headers.location, "/?auth=denied");
  }
});

test("Provisionamento · grava uma única lista de credenciais sem divulgá-las", () => {
  mkdirSync(".cache", { recursive: true });
  const cwd = mkdtempSync(resolve(".cache", "identity-"));
  const file = join(cwd, "secrets", "novo.json");
  const run = () =>
    spawnSync(
      process.execPath,
      [
        resolve("scripts/identity.mjs"),
        "lucas",
        "novo.json",
        "viewer",
        "filial1",
      ],
      { cwd, encoding: "utf8" },
    );
  try {
    const result = run();
    assert.equal(result.status, 0);
    const [account] = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(account.tenant, "filial1");
    assert.ok(
      /^[A-Z2-7]{32}$/.test(account.totp) && account.token.length >= 32,
    );
    assert.ok(
      ![account.token, account.totp].some((v) =>
        (result.stdout + result.stderr).includes(v),
      ),
    );
    assert.notEqual(run().status, 0);
    assert.ok(
      account.token === JSON.parse(readFileSync(file, "utf8"))[0].token,
    );
  } finally {
    unlinkSync(file);
    rmdirSync(join(cwd, "secrets"));
    rmdirSync(cwd);
  }
});
