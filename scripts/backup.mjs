import { DatabaseSync, backup } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const suffix = randomUUID().slice(0, 8);
const mode = process.argv[2] ?? "--sandbox";
if (
  !["--demo", "--private", "--sandbox", "--stream"].includes(mode) ||
  process.argv.length > 3
)
  throw Error("Use --demo, --private ou --sandbox.");

function ensureSingle(path) {
  const siblings =
    path === "data/demo.db" ? /^demo-.*\.db$/i : /^suite-.*\.db$/i;
  if (readdirSync("data").some((name) => siblings.test(name)))
    throw Error(
      "A cópia simples só atende uma empresa. Use o cofre com npm run vault para incluir todas as empresas.",
    );
}

async function snapshot(path, destination) {
  ensureSingle(path);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=5000");
    await backup(db, destination);
    ensureSingle(path);
  } finally {
    db.close();
  }
}

async function receive(destination) {
  const source = spawn(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "suite",
      "node",
      "scripts/backup.mjs",
      "--stream",
    ],
    { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] },
  );
  const [status, transfer] = await Promise.allSettled([
    once(source, "close"),
    pipeline(
      source.stdout,
      createWriteStream(destination, { flags: "wx", mode: 0o600 }),
    ),
  ]);
  if (transfer.status === "rejected") throw transfer.reason;
  if (status.status === "rejected" || status.value[0] !== 0)
    throw Error(
      "Cópia interrompida. Confira o serviço suite do Docker Compose.",
    );
}

function verify(file, profile) {
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA journal_mode=DELETE");
    const rows = db.prepare("PRAGMA integrity_check").all();
    if (
      rows.length !== 1 ||
      rows[0].integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()
    )
      throw Error("A cópia falhou na verificação de integridade.");
    const version = db.prepare("PRAGMA user_version").get().user_version;
    const tenant = db
      .prepare("SELECT value FROM settings WHERE key='tenant'")
      .get()?.value;
    if (
      ![0, 1, 2].includes(version) ||
      (tenant !== "default" && !(tenant === undefined && version < 2))
    )
      throw Error("Confira versão e empresa antes de iniciar a cópia.");
    const current = db
      .prepare("SELECT value FROM settings WHERE key='profile'")
      .get()?.value;
    const known = db
      .prepare("SELECT value FROM settings WHERE key='tenants'")
      .get()?.value;
    if (known && known !== "[]")
      throw Error("Use npm run vault para uma instalação multiempresa.");
    if (current !== profile)
      throw Error("O perfil do banco não corresponde à origem solicitada.");
  } finally {
    db.close();
  }
}

process.umask(0o077);
if (mode === "--stream") {
  if (process.env.CONTAINER !== "1" || process.stdout.isTTY)
    throw Error("Saída reservada ao processo de cópia.");
  const path = "data/.snapshot-" + randomUUID();
  try {
    await snapshot("data/suite.db", path);
    verify(path, "sandbox");
    await pipeline(createReadStream(path), process.stdout);
  } finally {
    rmSync(path, { force: true });
  }
} else {
  const profile = mode.slice(2);
  const dest = "data/backups/" + profile + "-" + stamp + "-" + suffix + ".db";
  const temp = dest + ".partial";
  mkdirSync("data/backups", { recursive: true, mode: 0o700 });
  try {
    if (mode === "--sandbox") await receive(temp);
    else
      await snapshot(
        mode === "--demo" ? "data/demo.db" : "data/suite.db",
        temp,
      );
    verify(temp, profile);
    renameSync(temp, dest);
    console.log("Cópia verificada em " + dest);
  } finally {
    rmSync(temp, { force: true });
  }
}
