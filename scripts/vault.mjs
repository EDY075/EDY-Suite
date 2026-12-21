import { DatabaseSync, backup } from "node:sqlite";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  archiveName,
  checkDB,
  clean,
  encrypt,
  exclusive,
  keyFile,
  keyFor,
  pattern,
  readManifest,
  required,
  separate,
  unpack,
  workspace,
  writeManifest,
} from "../infra/vault-core.mjs";

function companies(dir) {
  const result = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!/^suite(?:-.*)?\.db$/i.test(entry.name)) continue;
    if (!entry.isFile() || !pattern.test(entry.name))
      throw Error("Base inválida.");
    result.push(entry.name);
  }
  if (!result.includes("suite.db")) throw Error("Base principal ausente.");
  return result.sort();
}
async function run() {
  const source = realpathSync(process.env.EDY_DATA_DIR || "data");
  const vault = realpathSync(required(process.env.EDY_VAULT_DIR));
  separate(source, vault);
  const origin = statSync(source, { bigint: true }),
    target = statSync(vault, { bigint: true });
  if (origin.dev === target.dev && origin.ino === target.ino)
    throw Error("Volumes coincidentes.");
  const key = keyFor(vault);
  separate(source, realpathSync(keyFile()));
  const files = companies(source);
  const at = Date.now();
  const id = "suite-v1-" + at + "-" + randomBytes(12).toString("hex");
  const temp = mkdtempSync(join(vault, ".edy-tmp-"));
  const items = [];
  let published = false;
  try {
    await workspace(vault, async (work) => {
      separate(source, work);
      for (const [i, file] of files.entries()) {
        const db = new DatabaseSync(join(source, file), { readOnly: true });
        const item = join(work, file);
        try {
          db.exec("PRAGMA busy_timeout=5000");
          await backup(db, item);
        } finally {
          db.close();
        }
        const profile = checkDB(item, files);
        if (items.length && items[0].profile !== profile)
          throw Error("Perfis divergentes no lote.");
        const size = statSync(item).size;
        await encrypt(key, id, i, item, join(temp, i + ".edy"));
        items.push({ file, size, profile });
        rmSync(item);
      }
      writeManifest(key, temp, { id, at, items });
      await unpack(key, temp, id, work);
      if (JSON.stringify(companies(source)) !== JSON.stringify(files))
        throw Error("Origens mudaram.");
    });
    renameSync(temp, join(vault, id));
    published = true;
    console.log("Lote verificado", id, "· bases", items.length);
  } finally {
    if (!published) clean(vault, temp);
  }
}
function check(interval) {
  const vault = realpathSync(required(process.env.EDY_VAULT_DIR));
  const key = keyFor(vault);
  const latest = readdirSync(vault, { withFileTypes: true })
    .filter((f) => f.isDirectory() && archiveName.test(f.name))
    .map((f) => f.name)
    .sort()
    .at(-1);
  if (!latest) throw Error("Sem cópia.");
  const index = readManifest(key, join(vault, latest), latest);
  const age = Date.now() - index.at;
  if (age < 0 || age > interval * 2) throw Error("Cópia vencida.");
  console.log("Último lote recente com índice autenticado.");
}
async function main() {
  process.umask(0o077);
  const option = process.argv[2];
  if (process.argv.length > 3) throw Error();
  if (option === "--keygen") {
    const target = join(realpathSync(dirname(keyFile())), basename(keyFile()));
    separate(realpathSync(required(process.env.EDY_VAULT_DIR)), target);
    separate(resolve(process.env.EDY_DATA_DIR || "data"), target);
    writeFileSync(target, randomBytes(32), exclusive);
    console.log("Nova chave criada. Preserve-a separadamente.");
    return;
  }
  if (!option) return run();
  const minutes = Number(process.env.EDY_VAULT_INTERVAL_MIN || 360);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080)
    throw Error();
  const interval = minutes * 60000;
  if (option === "--check") return check(interval);
  if (option !== "--watch") throw Error();
  for (;;) {
    try {
      await run();
    } catch {
      console.error("Falha de cópia. Será feita nova tentativa.");
      await pause(Math.min(interval, 60000));
      continue;
    }
    await pause(interval);
  }
}
main().catch(() => {
  console.error(
    "Cofre indisponível. Confira configuração, empresa, chave, integridade e permissões.",
  );
  process.exitCode = 1;
});
