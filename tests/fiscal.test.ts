import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { base, seedBase } from "../server/base.ts";
import { init, seed, read, write } from "../server/fiscal.ts";
import { Problem, type Actor } from "../shared.ts";
const xml = readFileSync(
  new URL("../public/exemplo-nfe.xml", import.meta.url),
  "utf8",
);
const actor: Actor = { id: "a", role: "fiscal", name: "Lara" };
const dbOf = () => {
  const db = new DatabaseSync(":memory:");
  base(db);
  seedBase(db);
  init(db);
  return db;
};
const status = (n: number) => (e: unknown) =>
  e instanceof Problem && e.status === n;
test("NF-e de demonstração, conciliação, histórico, versão e chave única", () => {
  const db = dbOf();
  try {
    seed(db);
    const preview = write(db, actor, "preview", { xml, orderId: 1 }) as {
      issues: string[];
      cents: number;
    };
    assert.deepEqual(preview.issues, []);
    assert.equal(preview.cents, 150000);
    const n = write(db, actor, "import", { xml, orderId: 2 }) as {
      id: number;
      issues: string[];
    };
    assert.ok(n.issues.length);
    assert.throws(() => write(db, actor, "import", { xml }), status(409));
    const review = (version: number, action: string, other = {}) =>
      write(db, actor, "review", { id: n.id, version, action, ...other }) as {
        status: string;
        events: unknown[];
      };
    assert.throws(() => review(1, "check"), status(409));
    assert.throws(() => review(1, "escalate"), status(400));
    assert.equal(
      review(1, "escalate", { reason: "Pedido incorreto" }).status,
      "escalated",
    );
    assert.equal(review(2, "link", { orderId: 1 }).status, "pending");
    assert.throws(() => review(2, "check"), status(409));
    const final = review(3, "check");
    assert.equal(final.status, "checked");
    assert.equal(final.events.length, 4);
    assert.throws(() => review(4, "link", { orderId: 2 }), status(409));
    assert.equal(
      (
        read(db, actor, "list", { q: "PV-00001", status: "checked" }) as {
          total: number;
        }
      ).total,
      1,
    );
    assert.equal(
      db.prepare("SELECT stock FROM products WHERE id=1").get()?.stock,
      92,
    );
  } finally {
    db.close();
  }
});
test("Fiscal barra XML inválido, ambiguidades, acesso indevido e fechamento com diferença", () => {
  const db = dbOf();
  try {
    for (const value of [
      "<!DOCTYPE NFe>" + xml,
      xml.replace("375.0000", "375.0010"),
      xml.replace("4.0000", "4.5000"),
      xml.replace("4123</nNF>", "1</nNF>"),
      xml.replace("</ide>", "<mod>55</mod></ide>"),
      "<NFe/>",
    ]) {
      assert.throws(
        () => write(db, actor, "import", { xml: value }),
        status(400),
      );
    }
    assert.throws(
      () => write(db, { ...actor, role: "viewer" }, "import", { xml }),
      status(403),
    );
    const input = {
      xml: xml.replace("1500.00</vNF>", "1500.01</vNF>"),
      orderId: 1,
    };
    const result = write(db, actor, "import", input) as {
      id: number;
      status: string;
    };
    assert.equal(result.status, "divergent");
    assert.throws(
      () =>
        write(db, actor, "review", {
          id: result.id,
          version: 1,
          action: "check",
        }),
      status(409),
    );
  } finally {
    db.close();
  }
});
test("Fiscal registra conferência sem pedido com justificativa e mantém centavos", () => {
  const db = dbOf();
  try {
    const input = {
      xml: xml.replaceAll("1500.00", "1.16").replace("375.0000", "0.29"),
    };
    const n = write(db, actor, "import", input) as {
      id: number;
      issues: string[];
      cents: number;
    };
    assert.equal(n.cents, 116);
    assert.deepEqual(n.issues, []);
    const cmd = { id: n.id, version: 1, action: "check" };
    assert.throws(() => write(db, actor, "review", cmd), status(400));
    write(db, actor, "review", { ...cmd, reason: "Conferência documental." });
    assert.equal(
      (read(db, actor, "detail", { id: String(n.id) }) as { status: string })
        .status,
      "checked",
    );
  } finally {
    db.close();
  }
});
test("Pedido cancelado ou já conferido não permite concluir outra nota", () => {
  const db = dbOf();
  try {
    const invoice = (value: string) =>
      write(db, actor, "import", { xml: value, orderId: 1 }) as { id: number };
    const check = (id: number) =>
      write(db, actor, "review", { id, version: 1, action: "check" });
    const original = invoice(xml),
      other = invoice(xml.replaceAll("4123", "4124"));
    db.exec("UPDATE orders SET status='cancelled' WHERE id=1");
    assert.throws(() => check(original.id), status(409));
    db.exec("UPDATE orders SET status='confirmed' WHERE id=1");
    check(original.id);
    assert.throws(() => check(other.id), status(409));
  } finally {
    db.close();
  }
});

test("Prévia de múltiplos itens e limites do XML", () => {
  const db = dbOf();
  try {
    const line = xml.match(/<det[\s\S]+?<\/det>/)![0];
    const half = line.replace("4.0000", "2.0000").replace("1500.00", "750.00");
    const wrapped =
      "<nfeProc>" +
      xml
        .slice(xml.indexOf("<NFe "))
        .replace(line, half + half.replace('nItem="1"', 'nItem="2"')) +
      "</nfeProc>";
    const preview = write(db, actor, "preview", {
      xml: wrapped,
      orderId: 1,
    }) as { issues: string[]; lines: unknown[] };
    assert.deepEqual(preview.issues, []);
    assert.equal(preview.lines.length, 2);
    assert.throws(
      () => write(db, actor, "preview", { xml: " ".repeat(262145) }),
      status(413),
    );
    assert.equal((read(db, actor, "list", {}) as { total: number }).total, 0);
  } finally {
    db.close();
  }
});
