import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { userSchema } from "../server/app.ts";

const path = "secrets/users.json";
const names = {
  admin: "Ana Ribeiro",
  viewer: "Bruno Lima",
  manager: "Helena Costa",
  finance: "Igor Nunes",
  sales: "Caio Rocha",
  lab: "Diana Silva",
  fiscal: "Estela Souza",
  wms: "Felipe Moura",
  tms: "Gisele Dias",
};

mkdirSync("secrets", { recursive: true, mode: 0o700 });
const users = Object.entries(names).map(([role, name]) => ({
  id: name.split(" ")[0].toLowerCase(),
  role,
  name,
  token: randomBytes(32).toString("base64url"),
}));
try {
  writeFileSync(path, JSON.stringify(users, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  console.log("Credenciais individuais geradas em " + path);
} catch (e) {
  if (e.code !== "EEXIST") throw e;
}
try {
  userSchema.parse(JSON.parse(readFileSync(path, "utf8")));
} catch {
  throw new Error(
    "Revise o arquivo de credenciais local. Os dados existentes foram preservados.",
  );
}

execFileSync(
  "docker",
  ["compose", "up", "--build", "-d", "--wait", "--wait-timeout", "90", "suite"],
  {
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, SUITE_UID: String(process.getuid?.() || 1000) },
  },
);
const origin = "http://127.0.0.1:3411";
const health = await fetch(origin + "/health", {
  signal: AbortSignal.timeout(5000),
  redirect: "error",
});
const session = await fetch(origin + "/api/session", {
  signal: AbortSignal.timeout(5000),
  redirect: "error",
});
if (!health.ok || !(await health.json()).ok || session.status !== 401)
  throw new Error("Verifique a integridade e a autenticação do serviço local.");
console.log("Ambiente autenticado disponível em " + origin);
