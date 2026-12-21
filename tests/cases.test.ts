import { test } from "node:test";
import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { runCase } from "../server/cases.ts";
for (const key of [
  "offline",
  "duplicate",
  "invoice",
  "supply",
  "partial",
  "return",
  "maintenance",
  "conflict",
  "access",
  "assistant",
])
  test("Ensaio isolado · " + key, async () => {
    const db = new DatabaseSync(":memory:");
    const x = await runCase(db, { key });
    assert.equal(x.key, key);
    assert.ok(x.result && x.steps.length >= 2);
    assert.equal(db.isOpen, false);
    assert.equal(x.writes === 0, key === "access");
  });
