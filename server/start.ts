import { mkdirSync, readFileSync } from "node:fs";
import { buildApp } from "./app.ts";
const demo = process.argv.includes("--demo");
mkdirSync("data", { recursive: true });
const users = demo
  ? undefined
  : JSON.parse(
      readFileSync(process.env.EDY_USERS || "secrets/users.json", "utf8"),
    );
const app = await buildApp({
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
