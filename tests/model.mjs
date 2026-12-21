import { buildApp } from "../server/app.ts";
import { strict as assert } from "node:assert";
import { writeFileSync, mkdirSync } from "node:fs";
const app = await buildApp({ demo: true, model: true });
const results = [];
try {
  for (const [text, expected, check] of [
    ["O que está em rota para Fortaleza?", "tms", /PV-00009.*EXP-7109/],
    ["Onde estão os coletores na prateleira?", "wms", /COL-100.*A1-01/],
    ["Quais encomendas já chegaram?", "tms", /Entregue/],
  ]) {
    const start = performance.now();
    const r = await app.inject({
      url: "/api/hub/ask",
      method: "POST",
      payload: { text },
    });
    const a = r.json();
    assert.equal(r.statusCode, 200);
    assert.equal(a.mode, "Qwen · LoRA");
    assert.equal(a.area, expected);
    assert.ok(a.facts.length > 0);
    for (const fact of a.facts) assert.match(fact, check);
    results.push({
      text,
      area: a.area,
      mode: a.mode,
      ms: Math.round(performance.now() - start),
      hits: a.facts.length,
    });
  }
  mkdirSync(".cache", { recursive: true });
  writeFileSync(".cache/inference.json", JSON.stringify(results, null, 2));
  console.table(results);
} finally {
  await app.close();
}
