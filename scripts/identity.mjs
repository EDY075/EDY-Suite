import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateSecret } from "otplib";

const [id, file, role = "viewer", tenant] = process.argv.slice(2);
const acceptable = (v) => typeof v === "string" && /^[a-z0-9_-]{1,40}$/.test(v);
if (
  !acceptable(id) ||
  tenant === "default" ||
  !/^[a-z0-9_-]{1,48}\.json$/.test(file ?? "") ||
  ![
    "viewer",
    "manager",
    "finance",
    "sales",
    "lab",
    "fiscal",
    "tms",
    "wms",
    "admin",
  ].includes(role) ||
  (tenant !== undefined && !/^[a-z][a-z0-9-]{0,39}$/.test(tenant)) ||
  process.argv.length > 6
) {
  throw Error(
    "Uso: node scripts/identity.mjs <id> <nova-lista.json> [perfil] [empresa]",
  );
}
const user = {
  id,
  name: id,
  role,
  token: randomBytes(32).toString("base64url"),
  totp: generateSecret({ length: 20 }),
  ...(tenant ? { tenant } : {}),
};
mkdirSync("secrets", { recursive: true, mode: 0o700 });
writeFileSync(join("secrets", file), JSON.stringify([user], null, 2) + "\n", {
  flag: "wx",
  mode: 0o600,
});
console.log(
  "Lista gerada em secrets/" +
    file +
    ". Faça o provisionamento em canais separados antes de habilitar a conta.",
);
