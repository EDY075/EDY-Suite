import { token, createClient, api } from "../v1/client.mjs";
import { approved, filename, ready } from "./fixture.mjs";
process.env.PACT_DO_NOT_TRACK = "true";
const { Verifier } = await import("@pact-foundation/pact");
const auth = await token();
const client = createClient(auth);
const input = approved();
const verifier = new Verifier({
  provider: "EDY-Bridge",
  providerBaseUrl: api,
  proxyHost: "127.0.0.1",
  logLevel: "error",
  pactUrls: [filename],
  providerVersion: "1.0.0",
  publishVerificationResult: false,
  stateHandlers: {
    [ready]: async () => {
      await client.send(input);
    },
  },
  requestFilter: (req, res, next) => {
    if (!["/events", "/receipts"].includes(req.path)) return next();
    if (req.headers.authorization !== "Bearer example")
      return res.status(401).end();
    req.headers.authorization = "Bearer " + auth;
    next();
  },
});
await verifier.verifyProvider();
console.log(
  "Contrato conferido no provedor local autenticado. Nenhum contrato publicado.",
);
