import { mkdirSync, readFileSync } from "node:fs";
import { oidcSchema } from "./identity.ts";
import { buildApp, userSchema } from "./app.ts";
const demo = process.argv.includes("--demo");
mkdirSync("data", { recursive: true });
function settings() {
  try {
    if (demo) return {};
    const users = userSchema.parse(
      JSON.parse(
        readFileSync(process.env.EDY_USERS || "secrets/users.json", "utf8"),
      ),
    );
    const oidc = process.env.EDY_OIDC_FILE
      ? oidcSchema.parse(
          JSON.parse(readFileSync(process.env.EDY_OIDC_FILE, "utf8")),
        )
      : undefined;
    return { users, oidc };
  } catch {
    throw Error(
      "Não foi possível validar os arquivos de identidade. Confira a configuração e as permissões.",
    );
  }
}
const { users, oidc } = settings();
const app = await buildApp({
  oidc,
  proxy: process.env.EDY_EDGE_IP || undefined,
  origin: process.env.EDY_ORIGIN || undefined,
  enforceMfa: process.env.EDY_ENFORCE_MFA === "1",
  events: !demo,
  demo,
  users,
  model: process.env.EDY_MODEL !== "off",
  fixtures: process.env.EDY_SANDBOX === "1",
  file: demo ? "data/demo.db" : "data/suite.db",
});
console.log(
  await app.listen({
    port: Number(process.env.PORT || (demo ? 3410 : 3411)),
    host: !demo && process.env.CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1",
  }),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => void app.close());
