import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  createReadStream,
  createWriteStream,
  readFileSync,
  realpathSync,
  mkdirSync,
  mkdtempSync,
  statSync,
  lstatSync,
  rmSync,
  writeFileSync,
  closeSync,
  readSync,
  openSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { basename, join, relative, isAbsolute, resolve, sep } from "node:path";

export const pattern = /^suite(?:-[a-z][a-z0-9-]{0,39})?\.db$/;
export const archiveName = /^suite-v1-\d{13}-[a-f0-9]{24}$/;
export const exclusive = { flag: "wx", mode: 0o600, flush: true };
export const keyFile = () => resolve(required(process.env.EDY_VAULT_KEY_FILE));
export function required(value) {
  if (!value) throw Error("Configuração ausente.");
  return value;
}
export function separate(a, b) {
  const outside = (root, file) => {
    const rel = relative(root, file);
    return isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep);
  };
  if (!outside(a, b) || !outside(b, a)) throw Error("Locais sobrepostos.");
}
export function keyFor(archive) {
  const path = realpathSync(keyFile());
  separate(archive, path);
  if (statSync(path).size !== 32) throw Error("Chave inválida.");
  return readFileSync(path);
}
export function checkDB(file, files) {
  const filename = basename(file);
  const expected = filename === "suite.db" ? "default" : filename.slice(6, -3);
  if (!pattern.test(filename) || filename === "suite-default.db")
    throw Error("Nome inválido.");
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA trusted_schema=OFF;PRAGMA journal_mode=DELETE");
    const check = db.prepare("PRAGMA integrity_check").all();
    if (
      check.length !== 1 ||
      check[0].integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()
    )
      throw Error("Cópia inconsistente.");
    const version = db.prepare("PRAGMA user_version").get().user_version;
    if (![0, 1, 2].includes(version)) throw Error("Versão incompatível.");
    const profile = db
      .prepare("SELECT value FROM settings WHERE key='profile'")
      .get()?.value;
    if (!["private", "sandbox"].includes(profile))
      throw Error("Perfil inválido.");
    const tenant = db
      .prepare("SELECT value FROM settings WHERE key='tenant'")
      .get()?.value;
    if (
      tenant !== expected &&
      !(expected === "default" && tenant === undefined && version < 2)
    )
      throw Error("Empresa divergente.");
    db.prepare("SELECT id FROM orders LIMIT 1").get();
    if (expected === "default" && files) {
      const known = JSON.parse(
        db.prepare("SELECT value FROM settings WHERE key='tenants'").get()
          ?.value ?? "[]",
      );
      if (
        !Array.isArray(known) ||
        known.some((k) => !files.includes("suite-" + k + ".db"))
      )
        throw Error("Empresa ausente no lote.");
    }
    return profile;
  } finally {
    db.close();
  }
}

export function clean(parent, dir) {
  const path = realpathSync(dir);
  if (
    !basename(path).startsWith(".edy-tmp-") ||
    resolve(parent, basename(path)) !== path
  )
    throw Error("Diretório inválido.");
  rmSync(path, { force: true, recursive: true });
}

export async function workspace(archive, fn) {
  const dir = process.env.EDY_VAULT_SCRATCH || ".cache/vault";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const parent = realpathSync(dir);
  separate(parent, archive);
  const work = mkdtempSync(join(parent, ".edy-tmp-"));
  try {
    return await fn(work);
  } finally {
    clean(parent, work);
  }
}

const nonceSize = 12,
  tagSize = 16;
const aad = (id, index) => Buffer.from("EDY-Suite/v1/" + id + "/" + index);
export async function encrypt(key, id, index, source, destination) {
  const nonce = randomBytes(nonceSize);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad(id, index));
  async function* data(enc) {
    yield nonce;
    for await (const chunk of enc) yield chunk;
    yield cipher.getAuthTag();
  }
  await pipeline(
    createReadStream(source),
    cipher,
    data,
    createWriteStream(destination, { flags: "wx", mode: 0o600, flush: true }),
  );
}

async function decrypt(key, id, index, file, target, size) {
  const bytes = lstatSync(file);
  if (
    !bytes.isFile() ||
    bytes.size <= nonceSize + tagSize ||
    bytes.size !== size + nonceSize + tagSize
  )
    throw Error("Tamanho inválido.");
  const nonce = Buffer.alloc(nonceSize),
    tag = Buffer.alloc(tagSize);
  const fd = openSync(file, "r");
  try {
    if (
      readSync(fd, nonce, 0, nonceSize, 0) !== nonceSize ||
      readSync(fd, tag, 0, tagSize, bytes.size - tagSize) !== tagSize
    )
      throw Error("Arquivo incompleto.");
  } finally {
    closeSync(fd);
  }
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAAD(aad(id, index));
  decipher.setAuthTag(tag);
  await pipeline(
    createReadStream(file, { start: nonceSize, end: bytes.size - tagSize - 1 }),
    decipher,
    createWriteStream(target, { flags: "wx", mode: 0o600, flush: true }),
  );
}

export function writeManifest(key, dir, details) {
  const nonce = randomBytes(nonceSize),
    cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad(details.id, "manifest"));
  writeFileSync(
    join(dir, "index.edy"),
    Buffer.concat([
      nonce,
      cipher.update(JSON.stringify(details), "utf8"),
      cipher.final(),
      cipher.getAuthTag(),
    ]),
    exclusive,
  );
}

export function readManifest(key, dir, id) {
  const file = join(dir, "index.edy");
  const stat = lstatSync(file);
  if (
    !archiveName.test(id) ||
    !stat.isFile() ||
    stat.size > 1024 * 1024 ||
    stat.size <= nonceSize + tagSize
  )
    throw Error("Índice inválido.");
  const bytes = readFileSync(file);
  const cipher = createDecipheriv(
    "aes-256-gcm",
    key,
    bytes.subarray(0, nonceSize),
  );
  cipher.setAAD(aad(id, "manifest"));
  cipher.setAuthTag(bytes.subarray(-tagSize));
  const index = JSON.parse(
    Buffer.concat([
      cipher.update(bytes.subarray(nonceSize, -tagSize)),
      cipher.final(),
    ]).toString("utf8"),
  );
  if (
    index.id !== id ||
    !Number.isSafeInteger(index.at) ||
    index.at !== Number(id.split("-")[2]) ||
    !Array.isArray(index.items) ||
    !index.items.length
  )
    throw Error("Índice incompleto.");
  const filenames = new Set();
  for (const [i, item] of index.items.entries()) {
    if (
      !["private", "sandbox"].includes(item.profile) ||
      item.profile !== index.items[0].profile ||
      !pattern.test(item.file) ||
      filenames.has(item.file) ||
      !Number.isSafeInteger(item.size) ||
      item.size < 1
    )
      throw Error("Documento inválido.");
    const stat = lstatSync(join(dir, i + ".edy"));
    if (!stat.isFile() || stat.size !== item.size + nonceSize + tagSize)
      throw Error("Parte faltante.");
    filenames.add(item.file);
  }
  if (!filenames.has("suite.db")) throw Error("Base principal ausente.");
  return index;
}

export async function unpack(key, dir, id, work) {
  const index = readManifest(key, dir, id);
  for (const [i, item] of index.items.entries()) {
    const recovered = join(work, item.file);
    await decrypt(key, id, i, join(dir, i + ".edy"), recovered, item.size);
    if (
      checkDB(
        recovered,
        index.items.map((entry) => entry.file),
      ) !== item.profile
    )
      throw Error("Perfil incompatível.");
  }
  return index;
}
