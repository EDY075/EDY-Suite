import { DatabaseSync } from "node:sqlite";
import { existsSync, readdirSync } from "node:fs";
import { extname, basename, dirname } from "node:path";
import { z } from "zod";
import { base, seedBase } from "./base.ts";
import * as sales from "./sales.ts";
import * as lab from "./lab.ts";
import * as wms from "./wms.ts";
import * as tms from "./tms.ts";
import * as fiscal from "./fiscal.ts";
import * as bi from "./bi.ts";
import * as hub from "./hub.ts";
import * as batches from "./batches.ts";
import * as scenario from "./scenario.ts";
import * as ops from "./ops.ts";
import { Problem, type Actor } from "../shared.ts";
export const modules = { sales, lab, wms, tms, fiscal, bi, batches, scenario };
export function atomic<T>(db: DatabaseSync, fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const answer = fn();
    db.exec("COMMIT");
    return answer;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function storage(file: string, slug: string, profile: string) {
  const ext = extname(file);
  const name =
    slug === "default" || file === ":memory:"
      ? file
      : file.slice(0, file.length - ext.length) + "-" + slug + ext;
  const db = new DatabaseSync(name);
  try {
    const version = Number(
      db.prepare("PRAGMA user_version").get()?.user_version,
    );
    if (version > 2)
      throw Error("Versão mais recente do banco. Atualize a aplicação.");
    const populated = db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1",
      )
      .get();
    if (populated || version !== 0) {
      if (
        !db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='settings'",
          )
          .get()
      )
        throw Error("Banco sem identificação.");
      const value = (k: string) =>
        db.prepare("SELECT value FROM settings WHERE key=?").get(k)?.value;
      const legacy =
        version < 2 && slug === "default" && value("tenant") === undefined;
      if (value("profile") !== profile || (!legacy && value("tenant") !== slug))
        throw Error("Banco de outro ambiente ou empresa.");
    }
    db.exec(
      "PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON",
    );
    atomic(db, () => {
      base(db);
      db.prepare(
        "INSERT OR IGNORE INTO settings VALUES('profile',?),('tenant',?)",
      ).run(profile, slug);
      for (const mod of Object.values(modules)) mod.init(db);
      hub.init(db);
      ops.init(db);
      if (profile !== "private") {
        if (
          db.prepare("INSERT OR IGNORE INTO settings VALUES('seed','1')").run()
            .changes
        ) {
          seedBase(db);
          for (const [key, mod] of Object.entries(modules))
            if (key !== "batches") mod.seed(db);
        }
        if (
          db
            .prepare("INSERT OR IGNORE INTO settings VALUES('batch-seed','1')")
            .run().changes
        )
          batches.seed(db);
      }
      db.exec("PRAGMA user_version=2");
    });
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
export function openStores(file: string, users: Actor[], profile: string) {
  const entries = new Map<string, DatabaseSync>();
  const close = () => {
    for (const db of entries.values()) db.close();
    entries.clear();
  };
  try {
    const keys = new Set([
      "default",
      ...users.map((a) => a.tenant || "default"),
    ]);
    const disk = file !== ":memory:";
    if (disk && !existsSync(file)) {
      const ext = extname(file);
      const prefix = basename(file, ext) + "-";
      if (
        readdirSync(dirname(file)).some(
          (n) => n.startsWith(prefix) && n.endsWith(ext),
        )
      )
        throw Error(
          "Banco principal ausente. Restaure o conjunto de empresas.",
        );
    }
    const primary = storage(file, "default", profile);
    entries.set("default", primary);
    const known = z
      .array(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/))
      .parse(
        JSON.parse(
          String(
            primary
              .prepare("SELECT value FROM settings WHERE key='tenants'")
              .get()?.value ?? "[]",
          ),
        ),
      );
    if (disk) {
      const ext = extname(file),
        prefix = file.slice(0, file.length - ext.length);
      for (const k of known)
        if (!existsSync(prefix + "-" + k + ext))
          throw Error(
            "Banco de empresa ausente. Restaure o conjunto completo.",
          );
    }
    for (const key of keys)
      if (key !== "default") entries.set(key, storage(file, key, profile));
    const registry = Array.from(new Set([...known, ...keys]))
      .filter((k) => k !== "default")
      .sort();
    if (JSON.stringify(known) !== JSON.stringify(registry))
      primary
        .prepare("INSERT OR REPLACE INTO settings VALUES('tenants',?)")
        .run(JSON.stringify(registry));
    return {
      close,
      primary: entries.get("default")!,
      healthy: () =>
        [...entries.values()].every((db) => !!db.prepare("SELECT 1").get()),
      forActor(a: Actor) {
        const db = entries.get(a.tenant || "default");
        if (!db) throw new Problem(403, "Empresa indisponível.");
        return db;
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}
