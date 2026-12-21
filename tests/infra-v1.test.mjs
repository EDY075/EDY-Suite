import { test } from "node:test";
import assert from "node:assert/strict";
import { saleFromLab, event, scope } from "../infra/v1/service/contract.mjs";
import { rehearsal } from "../scripts/contracts.ts";
const sale = saleFromLab(rehearsal().sale.payload);
test("O envelope da venda conserva a identidade, filial e total e descarta dados pessoais", () => {
  assert.deepEqual(event(sale), ["01", "01", "PV-00001", "sale", 150000]);
  assert.equal(event({ ...sale, customer: "Cliente" }), null);
  assert.equal(event({ ...sale, key: "chave externa" }), null);
  assert.equal(event({ ...sale, branch: 2 }), null);
  assert.equal(event({ ...sale, company: "x".repeat(9) }), null);
  assert.equal(event({ ...sale, key: "x".repeat(97) }), null);
  assert.deepEqual(scope({ ...sale, key: "A_1:x-2.3" }), [
    "01",
    "01",
    "A_1:x-2.3",
  ]);
});
test("A admissão rejeita versão, tipos e valores ambíguos", () => {
  for (const cents of ["1", null, NaN, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(event({ ...sale, cents }), null);
  for (const payload of [
    null,
    {},
    [],
    { ...sale, version: 2 },
    { ...sale, kind: "cancel" },
  ])
    assert.equal(event(payload), null);
  const purchase = rehearsal().purchase;
  assert.deepEqual(
    event({
      ...sale,
      kind: "purchase",
      key: purchase.key,
      cents: purchase.payload.valorCentavos,
    }),
    ["01", "01", purchase.key, "purchase", 720000],
  );
});
