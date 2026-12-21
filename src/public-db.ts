import init, { type SqlValue } from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";
import type { DatabaseSync } from "node:sqlite";
const key = "edy-suite-v4";
export async function publicDb(temporary = false) {
  const SQL = await init({ locateFile: () => wasm });
  let raw: string | null = null;
  try {
    if (!temporary) raw = sessionStorage.getItem(key);
  } catch {}
  const data = raw
    ? Uint8Array.from(atob(raw), (x) => x.charCodeAt(0))
    : undefined;
  const sql = new SQL.Database(data);
  const functions = new Map<string, (v: SqlValue) => string>();
  function configure() {
    sql.run("PRAGMA foreign_keys=ON");
    for (const [name, fn] of functions) sql.create_function(name, fn);
  }
  configure();
  let dirty = false,
    transaction = false;
  function checkpoint() {
    if (temporary || !dirty || transaction) return;
    dirty = false;
    const data = sql.export();
    configure();
    let str = "";
    for (let i = 0; i < data.length; i += 8192)
      str += String.fromCharCode(...data.subarray(i, i + 8192));
    try {
      sessionStorage.setItem(key, btoa(str));
    } catch {
      try {
        sessionStorage.removeItem(key);
      } catch {}
      window.dispatchEvent(new Event("storage-full"));
    }
  }
  const db = {
    close() {
      sql.close();
    },
    function(name: string, _opt: unknown, fn: (v: SqlValue) => string) {
      functions.set(name, fn);
      sql.create_function(name, fn);
    },
    exec(s: string) {
      sql.exec(s);
      if (s === "BEGIN IMMEDIATE") transaction = true;
      if (s === "COMMIT" || s === "ROLLBACK") transaction = false;
      if (s !== "ROLLBACK") dirty = true;
      queueMicrotask(checkpoint);
    },
    prepare(s: string) {
      const rows = (args: SqlValue[]) => {
        const q = sql.prepare(s);
        try {
          q.bind(args);
          const res = [];
          while (q.step()) res.push(q.getAsObject());
          if (!/^\s*(SELECT|WITH)\b/i.test(s) && sql.getRowsModified()) {
            dirty = true;
            queueMicrotask(checkpoint);
          }
          return res;
        } finally {
          q.free();
        }
      };
      return {
        get: (...args: SqlValue[]) => rows(args)[0],
        all: (...args: SqlValue[]) => rows(args),
        run(...args: SqlValue[]) {
          rows(args);
          return {
            changes: sql.getRowsModified(),
            lastInsertRowid: sql.exec("SELECT last_insert_rowid()")[0]
              .values[0][0],
          };
        },
      };
    },
  } as unknown as DatabaseSync;
  return { db, first: !data };
}
