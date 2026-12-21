import assert from "node:assert/strict";
import { mkdirSync, unlinkSync, existsSync } from "node:fs";
import { createClient } from "../v1/client.mjs";
import { approved, directory, filename, ready } from "./fixture.mjs";
process.env.PACT_DO_NOT_TRACK = "true";
const { PactV3, MatchersV3 } = await import("@pact-foundation/pact");
const input = approved();
const { company, branch, key } = input;
mkdirSync(directory, { recursive: true });
if (existsSync(filename)) unlinkSync(filename);
const pact = new PactV3({
  consumer: "EDY-Suite",
  provider: "EDY-Bridge",
  dir: directory,
  host: "127.0.0.1",
  logLevel: "error",
});
const headers = {
  "Content-Type": "application/json",
  Authorization: "Bearer example",
};
const id = MatchersV3.regex("^[1-9][0-9]*$", "42");
pact
  .given(ready)
  .uponReceiving("Reenvio da mesma compra")
  .withRequest({ method: "POST", path: "/events", body: input, headers })
  .willRespondWith({ status: 202, body: { id, duplicate: true } });
pact
  .given(ready)
  .uponReceiving("Consulta do recibo")
  .withRequest({
    method: "GET",
    path: "/receipts",
    query: { company, branch, key },
    headers,
  })
  .willRespondWith({
    status: 200,
    body: { id, status: "confirmed", kind: "purchase", cents: 720000 },
  });
pact
  .given(ready)
  .uponReceiving("Tentativa de alterar o valor associado à chave")
  .withRequest({
    method: "POST",
    path: "/events",
    body: { ...input, cents: 720001 },
    headers,
  })
  .willRespondWith({
    status: 409,
    body: { error: "Chave com outro conteúdo." },
  });
await pact.executeTest(async (server) => {
  const client = createClient("example", server.url);
  const receipt = await client.send(input);
  assert.equal(receipt.id, "42");
  const result = await client.call("/events", { ...input, cents: 720001 }, 409);
  assert.equal(result.error, "Chave com outro conteúdo.");
});
assert.ok(existsSync(filename));
console.log(
  "Consumidor verificado com a compra aprovada pelo módulo EAI em memória.",
);
