import { strict as assert } from "node:assert";
import { test } from "node:test";
import { rehearsal, verifyPurchase } from "../scripts/contracts.ts";

test("Ensaio offline reproduz um recibo do Lab e uma compra distinta", () => {
  const report = rehearsal();
  assert.deepEqual(rehearsal(), report);
  assert.equal(report.sale.receipt, "SIM-LAB-000001");
  assert.equal(report.sale.receipts, 1);
  assert.equal(report.sale.payload?.origem, "PV-00001");
  assert.equal(report.sale.payload?.totalCentavos, 150000);
  assert.equal(report.purchase.payload.pedido, "SC-0007");
  assert.equal(report.purchase.payload.valorCentavos, 720000);
  assert.throws(() => verifyPurchase(report.sale));
});

test("Compra recusa sequência, empresa, valor e chave divergentes", () => {
  const e = rehearsal().purchase;
  const [m, f] = e.decisions;
  for (const patch of [
    { decisions: [m] },
    { decisions: [f, m] },
    { decisions: [m, { ...f, action: "reject" }] },
    { decisions: [m, { ...f, org: "outra" }] },
    { decisions: [m, { ...f, version: 1 }] },
    { payload: { ...e.payload, valorCentavos: 720001 } },
    { payload: { ...e.payload, pedido: "PV-00001" } },
    { key: "flow:incorreta" },
  ])
    assert.throws(() => verifyPurchase({ ...e, ...patch }));
});

test("A alçada financeira começa acima de R$ 5.000,00 no cenário do Flow", () => {
  const e = rehearsal().purchase;
  e.decisions.pop();
  e.request.cents = e.payload.valorCentavos = 500000;
  verifyPurchase(e);
  e.request.cents = e.payload.valorCentavos = 500001;
  assert.throws(() => verifyPurchase(e));
});
