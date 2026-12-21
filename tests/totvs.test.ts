import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { base, seedBase } from "../server/base.ts";
import * as lab from "../server/lab.ts";
import {
  sample,
  flatten,
  parseReceipt,
  rebuild,
  validate,
} from "../totvs/src/contract.ts";
test("O inspetor preserva o JSON dos recibos simulados no Protheus Lab", () => {
  const db = new DatabaseSync(":memory:");
  const actor = { id: "qa", name: "Teste", role: "lab" } as const;
  try {
    base(db);
    seedBase(db);
    lab.init(db);
    lab.seed(db);
    const scope = { company: "01", branch: "01" };
    const rows = lab
      .read(db, actor, "list", scope)
      .items.filter((i) => !i.issues.length);
    assert.ok(rows.length >= 4);
    for (const { id, version, skuVersion, customerVersion } of rows) {
      const receipt = lab.write(db, actor, "simulate", {
        ...scope,
        id,
        version,
        skuVersion,
        customerVersion,
      }).snapshot!;
      const parsed = parseReceipt(JSON.stringify(receipt));
      if (id === 1) assert.deepEqual(parsed, sample);
      assert.deepEqual(rebuild(flatten(parsed)), receipt);
    }
  } finally {
    db.close();
  }
});
test("Recusa estruturas truncadas, campos inesperados e alterações de tipo", () => {
  for (const value of [
    null,
    {},
    { ...sample, SC5: null },
    { ...sample, SC6: [] },
    { ...sample, SC6: sample.SC6.concat(sample.SC6) },
    { ...sample, schema: "edy.lab.v2" },
    { ...sample, totalCentavos: "150000" },
    { ...sample, uid: "a" },
    { ...sample, totalCentavos: 1.2 },
  ]) {
    assert.throws(() => parseReceipt(JSON.stringify(value)));
  }
});
test("O rascunho com divergência monetária ou de cadastro fica bloqueado", () => {
  for (const patch of [
    { "SC6.C6_PRCVEN": "375.01" },
    { "SC6.C6_PRCVEN": "375,00" },
    { "SC6.C6_QTDVEN": "5" },
    { filial: "?" },
    { empresa: "001234567" },
    { "SC5.C5_LOJACLI": "" },
    { totalCentavos: "0150000" },
    { "SC6.C6_QTDVEN": "9007199254740991" },
    { "SC6.C6_PRODUTO": "ABC/" },
    { origem: "PV-00000" },
  ]) {
    const f = { ...flatten(sample), ...patch };
    assert.ok(validate(f).errors.size);
    assert.throws(() => rebuild(f));
  }
  const adjusted = rebuild({
    ...flatten(sample),
    "SC6.C6_QTDVEN": "5",
    totalCentavos: "187500",
  });
  assert.equal(adjusted.SC6[0].C6_QTDVEN, 5);
  assert.equal(sample.SC6[0].C6_QTDVEN, 4);
});
