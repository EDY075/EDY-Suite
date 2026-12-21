import { strict as assert } from "node:assert";
import { mkdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { base, seedBase } from "../server/base.ts";
import * as lab from "../server/lab.ts";
import { orderNo } from "../shared.ts";

const scope = { company: "01", branch: "01" };
const operator = { id: "ensaio", name: "Laboratório", role: "lab" } as const;

export function verifySale(row: lab.LabRow) {
  assert.equal(row.issues.length, 0);
  assert.ok(row.receipt && row.receiptId);
  assert.equal(
    row.receipt,
    "SIM-LAB-" + String(row.receiptId).padStart(6, "0"),
  );
  assert.equal(row.operator, operator.name);
  assert.deepEqual(row.snapshot, row.payload);
  const sale = row.payload;
  assert.equal(sale.schema, "edy.lab.v1");
  assert.equal(sale.origem, orderNo(row.id));
  assert.equal(sale.empresa, scope.company);
  assert.equal(sale.filial, scope.branch);
  assert.deepEqual(sale.SC5, { C5_CLIENTE: row.client, C5_LOJACLI: row.store });
  assert.equal(sale.SC6.length, 1);
  const item = sale.SC6[0];
  assert.equal(item.C6_ITEM, "01");
  assert.equal(item.C6_PRODUTO, row.product);
  assert.equal(item.C6_QTDVEN, row.qty);
  assert.equal(sale.valorUnitarioCentavos, row.unitCents);
  assert.equal(item.C6_PRCVEN, (row.unitCents / 100).toFixed(2));
  assert.equal(sale.totalCentavos, row.qty * row.unitCents);
  assert.ok(Number.isSafeInteger(sale.totalCentavos) && sale.totalCentavos > 0);
}

function exerciseSale() {
  const db = new DatabaseSync(":memory:");
  try {
    base(db);
    seedBase(db);
    lab.init(db);
    lab.seed(db);
    const row = lab.read(db, operator, "list", { ...scope, q: "PV-00001" })
      .items[0];
    assert.equal(row.id, 1);
    const { id, version, customerVersion, skuVersion } = row;
    const command = { ...scope, id, version, customerVersion, skuVersion };
    const first = lab.write(db, operator, "simulate", command);
    const second = lab.write(db, operator, "simulate", command);
    verifySale(first);
    verifySale(second);
    assert.equal(first.receipt, second.receipt);
    const history = lab.read(db, operator, "list", {
      ...scope,
      tab: "history",
    });
    assert.equal(history.total, 1);
    verifySale(history.items[0]);
    assert.equal(history.items[0].receipt, first.receipt);
    assert.deepEqual(history.items[0].snapshot, row.payload);
    return {
      command,
      sku: row.sku,
      receipt: first.receipt,
      operator: first.operator,
      submissions: 2,
      receipts: history.total,
      payload: first.snapshot,
    };
  } finally {
    db.close();
  }
}

// Contrato local do EDY Flow, congelado para o ensaio sem PostgreSQL.
const approval = z.strictObject({
  id: z.uuid(),
  org: z.string().min(1),
  request: z.strictObject({
    id: z.number().int().positive(),
    vendor: z.string().trim().min(2),
    center: z.string().trim().min(2),
    cents: z.number().int().positive(),
  }),
  decisions: z.array(
    z.strictObject({
      role: z.enum(["manager", "finance"]),
      org: z.string(),
      action: z.literal("approve"),
      version: z.number().int().positive(),
    }),
  ),
  key: z.string(),
  payload: z.strictObject({
    evento: z.literal("compra.aprovada"),
    pedido: z.string(),
    fornecedor: z.string(),
    centro: z.string(),
    valorCentavos: z.number().int().positive(),
  }),
});

export function verifyPurchase(input: unknown) {
  const event = approval.parse(input);
  const { request, org } = event;
  const roles = request.cents > 500000 ? ["manager", "finance"] : ["manager"];
  assert.deepEqual(
    event.decisions,
    roles.map((role, i) => ({ role, org, action: "approve", version: i + 1 })),
  );
  assert.equal(event.key, "flow:" + event.id);
  assert.deepEqual(event.payload, {
    evento: "compra.aprovada",
    pedido: "SC-" + String(request.id).padStart(4, "0"),
    fornecedor: request.vendor,
    centro: request.center,
    valorCentavos: request.cents,
  });
  return event;
}

export function rehearsal() {
  return {
    format: "edy.rehearsal.v1",
    mode: "offline",
    sale: exerciseSale(),
    purchase: verifyPurchase({
      id: "c309dedb-10c1-437d-ad9a-0a8bcf60ca47",
      org: "laboratorio",
      request: { id: 7, vendor: "Loja de teste", center: "TI", cents: 720000 },
      decisions: [
        { role: "manager", org: "laboratorio", action: "approve", version: 1 },
        { role: "finance", org: "laboratorio", action: "approve", version: 2 },
      ],
      key: "flow:c309dedb-10c1-437d-ad9a-0a8bcf60ca47",
      payload: {
        evento: "compra.aprovada",
        pedido: "SC-0007",
        fornecedor: "Loja de teste",
        centro: "TI",
        valorCentavos: 720000,
      },
    }),
  };
}
if (import.meta.main) {
  const report = rehearsal();
  const path = ".cache/contracts/ensaio-v1.json";
  mkdirSync(".cache/contracts", { recursive: true });
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(
    "Venda",
    report.sale.payload?.origem,
    "·",
    report.sale.receipt,
    "· um recibo em dois envios locais",
  );
  console.log(
    "Compra",
    report.purchase.payload.pedido,
    "· cenário fictício com aprovação de gestão e financeiro",
  );
  console.log("Ensaio offline em", path, "· sem conexão a Protheus ou Fluig");
}
