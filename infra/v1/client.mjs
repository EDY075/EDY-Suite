import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { event } from "./service/contract.mjs";
export const api = "http://127.0.0.1:3461";
export const request = (url, options = {}) =>
  fetch(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
export async function until(fn, ms = 35000) {
  const end = Date.now() + ms;
  do {
    try {
      const r = await fn();
      if (r) return r;
    } catch (err) {
      if (err instanceof assert.AssertionError) throw err;
    }
    await delay(500);
  } while (Date.now() < end);
  throw new Error(
    "Tempo esgotado em " +
      (fn.name || "consulta") +
      ". Consulte docker compose ps e logs no diretório infra/v1.",
  );
}
export async function token() {
  const res = await request(
    "http://127.0.0.1:3462/realms/edy/protocol/openid-connect/token",
    {
      method: "POST",
      body: new URLSearchParams({
        client_id: "suite",
        client_secret: readFileSync(
          new URL("./.cache/client", import.meta.url),
          "utf8",
        ).trim(),
        grant_type: "client_credentials",
      }),
    },
  );
  if (!res.ok) throw new Error("Keycloak indisponível.");
  return (await res.json()).access_token;
}
export function createClient(auth, apiUrl = api) {
  async function call(path, data, expected = data ? 202 : 200) {
    const res = await request(apiUrl + path, {
      method: data ? "POST" : "GET",
      body: data ? JSON.stringify(data) : undefined,
      headers: {
        authorization: "Bearer " + auth,
        "content-type": "application/json",
      },
    });
    assert.equal(res.status, expected, path + " HTTP " + res.status);
    return res.json();
  }
  const receipt = ({ company, branch, key }, expected = 200) =>
    call(
      "/receipts?" + new URLSearchParams({ company, branch, key }),
      null,
      expected,
    );
  async function send(input) {
    if (!event(input)) throw new Error("Formato de evento inválido.");
    const result = await call("/events", input);
    const r = await until(async function conciliacao() {
      const state = await receipt(input);
      if (state.status === "confirmed") return state;
    });
    assert.equal(result.id, r.id);
    assert.equal(input.kind, r.kind);
    assert.equal(input.cents, r.cents);
    return r;
  }
  return { call, receipt, send };
}
