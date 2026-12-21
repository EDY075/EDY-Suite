import { DatabaseSync } from "node:sqlite";
import { base } from "../../server/base.ts";
import * as lab from "../../server/lab.ts";
import * as exchange from "../../server/exchange.ts";
import { strict as assert } from "node:assert";
import { resolve } from "node:path";

export const directory = resolve(import.meta.dirname, ".cache", "contracts");
export const filename = resolve(directory, "EDY-Suite-EDY-Bridge.json");
export const ready = "Pedido de compra aprovado e conciliado";
export function approved() {
  const db = new DatabaseSync(":memory:");
  const user = (id) => ({ id, role: "admin", name: id });
  try {
    base(db);
    lab.init(db);
    exchange.init(db);
    const request = exchange.write(db, user("sales"), "request", {
      company: "PACT",
      branch: "01",
      supplier: "Fornecedor de ensaio",
      center: "TI",
      cents: 720000,
    });
    const manager = exchange.write(db, user("manager"), "approve", request);
    assert.equal(manager.state, "finance");
    const result = exchange.write(db, user("finance"), "approve", {
      id: manager.id,
      version: manager.version,
    });
    assert.equal(result.state, "approved");
    const packet = exchange.read(db, user("operator"), "board", {}).queue[0]
      .packet;
    assert.deepEqual(packet, {
      version: 1,
      company: "PACT",
      branch: "01",
      key: "SC-0001",
      kind: "purchase",
      cents: 720000,
    });
    return packet;
  } finally {
    db.close();
  }
}
