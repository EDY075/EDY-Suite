import type { DatabaseSync } from "node:sqlite";
export function base(db: DatabaseSync) {
  db.exec(`
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE, name TEXT NOT NULL, location TEXT NOT NULL, stock INTEGER NOT NULL CHECK(stock>=0 AND stock<=100000000), reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=stock), cents INTEGER NOT NULL CHECK(cents>0), version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, customer TEXT NOT NULL, city TEXT NOT NULL, productId INTEGER NOT NULL REFERENCES products(id), qty INTEGER NOT NULL CHECK(qty>0), unitCents INTEGER NOT NULL CHECK(unitCents>0), status TEXT NOT NULL CHECK(status IN ('confirmed','reserved','picked','shipped','delivered','cancelled')), version INTEGER NOT NULL DEFAULT 1, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS eai_sales(orderId INTEGER PRIMARY KEY REFERENCES orders(id));
CREATE INDEX IF NOT EXISTS order_state ON orders(status,id DESC);
CREATE INDEX IF NOT EXISTS order_created ON orders(createdAt);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, actor TEXT NOT NULL, area TEXT NOT NULL, route TEXT NOT NULL, ref TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS operations(actor TEXT, token TEXT, path TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(actor,token));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
}
export function seedBase(db: DatabaseSync) {
  const names = [
    "Coletor de dados",
    "Leitor de código de barras",
    "Impressora térmica",
    "Bobina adesiva",
    "Terminal de caixa",
    "Balança de bancada",
    "Roteador industrial",
    "Lacre numerado",
  ];
  const items = [37500, 26900, 130000, 3200, 318000, 71000, 99900, 800];
  const put = db.prepare(
    "INSERT INTO products (sku,name,location,stock,cents) VALUES (?,?,?,?,?)",
  );
  names.forEach((n, i) =>
    put.run(
      [
        "COL-100",
        "LEI-200",
        "IMP-310",
        "BOB-120",
        "TER-340",
        "BAL-140",
        "ROT-500",
        "LAC-600",
      ][i],
      n,
      "A" + (1 + Math.floor(i / 4)) + "-0" + ((i % 4) + 1),
      [92, 67, 28, 521, 41, 14, 18, 530][i],
      items[i],
    ),
  );
  const add = db.prepare(
    "INSERT INTO orders(customer,city,productId,qty,unitCents,status,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?)",
  );
  const now = Date.now();
  for (let i = 0; i < 12; i++) {
    const status = [
      "confirmed",
      "confirmed",
      "confirmed",
      "confirmed",
      "reserved",
      "reserved",
      "picked",
      "picked",
      "shipped",
      "shipped",
      "delivered",
      "delivered",
    ][i];
    const at = now - (i * i + 1) * 3600000;
    const qty = [4, 7, 3, 10, 2, 4, 3, 12, 2, 1, 3, 8][i];
    add.run(
      [
        "Horizonte Distribuição",
        "Armazém Aurora",
        "Norte Equipamentos",
        "Pátio Sul",
        "Grupo Leste",
        "Comercial Atlântico",
      ][i % 6],
      ["São Paulo", "Campinas", "Fortaleza", "Curitiba", "Vitória", "Recife"][
        i % 6
      ],
      1 + (i % 8),
      qty,
      items[i % 8],
      status,
      at,
      at,
    );
    if (["reserved", "picked"].includes(status))
      db.prepare("UPDATE products SET reserved=reserved+? WHERE id=?").run(
        qty,
        1 + (i % 8),
      );
  }
}
