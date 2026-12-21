import { test, type TestContext } from "node:test";
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join, dirname, basename } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { base, seedBase } from "../server/base.ts";

function setup(t: TestContext) {
  const parent = resolve(".cache");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "recovery-"));
  const data = join(root, "data"),
    vault = join(root, "vault"),
    scratch = join(root, "scratch"),
    key = join(root, "vault.key");
  for (const d of [data, vault, scratch]) mkdirSync(d);
  const opened: DatabaseSync[] = [];
  t.after(() => {
    for (const x of opened) x.close();
    if (
      dirname(resolve(root)) !== parent ||
      !basename(root).startsWith("recovery-")
    )
      throw Error("Pasta inválida.");
    rmSync(root, { recursive: true, force: true });
  });
  function run(
    script: string,
    args: string[] = [],
    extra: Record<string, string> = {},
    code = 0,
  ) {
    const r = spawnSync(
      process.execPath,
      ["scripts/" + script + ".mjs", ...args],
      {
        encoding: "utf8",
        windowsHide: true,
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          EDY_DATA_DIR: data,
          EDY_VAULT_KEY_FILE: key,
          EDY_VAULT_DIR: vault,
          EDY_VAULT_SCRATCH: scratch,
          ...extra,
        },
      },
    );
    assert.equal(r.status, code, r.stderr + " " + r.stdout);
    assert.doesNotMatch(
      r.stdout + r.stderr,
      /Horizonte|vault\.key|suite-filial|SECRET_TEST/i,
    );
    assert.deepEqual(readdirSync(scratch), []);
  }
  run("vault", ["--keygen"]);
  function db(name: string, tenant?: string) {
    const x = new DatabaseSync(join(data, name));
    base(x);
    seedBase(x);
    x.prepare("INSERT INTO settings VALUES('profile','private')").run();
    if (tenant)
      x.prepare("INSERT INTO settings VALUES('tenant',?)").run(tenant);
    x.exec("PRAGMA journal_mode=WAL");
    opened.push(x);
    return x;
  }
  const snapshot = () => {
    run("vault");
    const names = readdirSync(vault);
    assert.equal(names.length, 1);
    return join(vault, names[0]);
  };
  return { root, data, vault, key, scratch, db, run, snapshot };
}

test("Cofre · WAL, múltiplas empresas, ensaio e recuperação sem substituir a origem", (t) => {
  const { root, data, vault, db, run, snapshot } = setup(t);
  const source = db("suite.db", "default");
  db("suite-filial.db", "filial");
  source.exec("UPDATE orders SET customer='SECRET_TEST' WHERE id=1");
  const archive = snapshot();
  run("vault", ["--check"]);
  assert.deepEqual(readdirSync(archive).sort(), [
    "0.edy",
    "1.edy",
    "index.edy",
  ]);
  for (const item of readdirSync(archive))
    assert.doesNotMatch(
      readFileSync(join(archive, item)).toString(),
      /Horizonte|SECRET_TEST|SQLite format 3|suite-filial/,
    );
  source.exec("UPDATE orders SET customer='Novo nome' WHERE id=1");
  run("recovery", [archive]);
  run("recovery", [archive, data], {}, 1);
  run("recovery", [archive, join(vault, "destino")], {}, 1);
  const restored = join(root, "restored");
  run("recovery", [archive, restored]);
  run("recovery", [archive, restored], {}, 1);
  assert.equal(
    source.prepare("SELECT customer FROM orders WHERE id=1").get()?.customer,
    "Novo nome",
  );
  const check = new DatabaseSync(join(restored, "suite.db"), {
    readOnly: true,
  });
  try {
    assert.equal(
      check.prepare("SELECT customer FROM orders WHERE id=1").get()?.customer,
      "SECRET_TEST",
    );
  } finally {
    check.close();
  }
  assert.ok(existsSync(join(restored, "suite-filial.db")));
});
test("Cofre · lote adulterado, truncado ou com chave incorreta não é publicado", (t) => {
  const { root, key, db, run, snapshot } = setup(t);
  db("suite.db");
  const archive = snapshot();
  const restored = join(root, "restored");
  const alt = key + ".other";
  run("vault", ["--keygen"], { EDY_VAULT_KEY_FILE: alt });
  run("recovery", [archive, restored], { EDY_VAULT_KEY_FILE: alt }, 1);
  for (const file of ["0.edy", "index.edy"]) {
    const target = join(archive, file),
      bytes = readFileSync(target);
    const changed = Buffer.from(bytes);
    changed[17] ^= 1;
    writeFileSync(target, changed);
    run("recovery", [archive, restored], {}, 1);
    assert.equal(existsSync(restored), false);
    writeFileSync(target, bytes.subarray(0, 30));
    run("recovery", [archive, restored], {}, 1);
    assert.equal(existsSync(restored), false);
    writeFileSync(target, bytes);
  }
  run("recovery", [archive]);
});
test("Cofre · não aceita diretórios sobrepostos, mudança de empresa ou chave existente", (t) => {
  const { root, data, key, vault, db, run } = setup(t);
  const original = readFileSync(key);
  run("vault", ["--keygen"], {}, 1);
  assert.deepEqual(readFileSync(key), original);
  const badKey = join(vault, "unsafe.key");
  run("vault", ["--keygen"], { EDY_VAULT_KEY_FILE: badKey }, 1);
  assert.equal(existsSync(badKey), false);
  run("vault", [], {}, 1);
  run("vault", ["--check"], {}, 1);
  db("suite.db", "default");
  const sub = join(data, "sub");
  mkdirSync(sub);
  for (const folder of [data, sub, root, join(root, "ausente")])
    run("vault", [], { EDY_VAULT_DIR: folder }, 1);
  db("suite-filial.db", "outra");
  run("vault", [], {}, 1);
  assert.deepEqual(readdirSync(vault), []);
});
test("Cofre · serviço agendado executa uma cópia imediata e sinaliza saúde", async (t) => {
  const { db, run, data, vault, key, scratch } = setup(t);
  db("suite.db", "default");
  const child = spawn(process.execPath, ["scripts/vault.mjs", "--watch"], {
    windowsHide: true,
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      EDY_DATA_DIR: data,
      EDY_VAULT_KEY_FILE: key,
      EDY_VAULT_DIR: vault,
      EDY_VAULT_SCRATCH: scratch,
      EDY_VAULT_INTERVAL_MIN: "60",
    },
  });
  const closed = once(child, "close");
  try {
    const [first] = await once(child.stdout, "data", {
      signal: AbortSignal.timeout(15000),
    });
    assert.match(String(first), /Lote verificado/);
    run("vault", ["--check"]);
    assert.equal(readdirSync(vault).length, 1);
  } finally {
    child.kill();
    await closed;
  }
});
test("Cofre · exige base principal, perfil uniforme e versão suportada", (t) => {
  const { db, run, vault } = setup(t);
  const filial = db("suite-filial.db", "filial");
  run("vault", [], {}, 1);
  const primary = db("suite.db", "default");
  filial.exec("UPDATE settings SET value='sandbox' WHERE key='profile'");
  run("vault", [], {}, 1);
  filial.exec(
    "UPDATE settings SET value='private' WHERE key='profile';PRAGMA user_version=3",
  );
  run("vault", [], {}, 1);
  filial.exec("PRAGMA user_version=2");
  primary.exec("PRAGMA user_version=2;DELETE FROM settings WHERE key='tenant'");
  run("vault", [], {}, 1);
  assert.deepEqual(readdirSync(vault), []);
  primary.exec(
    "INSERT INTO settings VALUES('tenant','default'),('tenants',json_array('filial','norte'))",
  );
  run("vault", [], {}, 1);
  assert.deepEqual(readdirSync(vault), []);
  primary.exec(
    "UPDATE settings SET value=json_array('filial') WHERE key='tenants'",
  );
  run("vault");
  assert.equal(readdirSync(vault).length, 1);
});

test("Recuperação · recusa lote autenticado incompleto, misto ou de versão futura", async (t) => {
  const { db, root, data, key, vault, run } = setup(t);
  const modulePath = "../infra/vault-core.mjs";
  const { encrypt, writeManifest } = await import(modulePath);
  const primary = db("suite.db", "default");
  primary.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const filial = db("suite-filial.db", "filial");
  filial.exec(
    "UPDATE settings SET value='sandbox' WHERE key='profile';PRAGMA wal_checkpoint(TRUNCATE)",
  );
  for (const mode of ["ausente", "misto", "futuro"]) {
    const at = Date.now(),
      id = "suite-v1-" + at + "-" + "0".repeat(24),
      archive = join(vault, id),
      target = join(root, "restore");
    mkdirSync(archive);
    const items = [];
    if (mode === "futuro")
      filial.exec(
        "UPDATE settings SET value='private' WHERE key='profile'; PRAGMA user_version=100;PRAGMA wal_checkpoint(TRUNCATE)",
      );
    const names =
      mode === "ausente"
        ? ["suite-filial.db"]
        : ["suite.db", "suite-filial.db"];
    for (const [i, file] of names.entries()) {
      const source = join(data, file);
      await encrypt(
        readFileSync(key),
        id,
        i,
        source,
        join(archive, i + ".edy"),
      );
      items.push({
        file,
        profile:
          file === "suite-filial.db" && mode !== "futuro"
            ? "sandbox"
            : "private",
        size: readFileSync(source).length,
      });
    }
    writeManifest(readFileSync(key), archive, { id, at, items });
    run("recovery", [archive, target], {}, 1);
    assert.ok(!existsSync(target));
  }
});

test("Cópia simples · mantém empresa única 0.1 e direciona múltiplas empresas para o cofre", (t) => {
  const { db, root, data } = setup(t);
  db("suite.db");
  const command = (mode: string) =>
    spawnSync(process.execPath, [resolve("scripts/backup.mjs"), mode], {
      encoding: "utf8",
      cwd: root,
      windowsHide: true,
      env: {
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        CONTAINER: "1",
      },
    });
  const first = command("--private");
  assert.equal(first.status, 0, first.stderr);
  const saved = readdirSync(join(data, "backups"));
  assert.equal(saved.length, 1);
  db("suite-filial.db", "filial");
  for (const mode of ["--private", "--stream"]) {
    const r = command(mode);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /npm run vault/);
  }
  assert.deepEqual(readdirSync(join(data, "backups")), saved);
});
