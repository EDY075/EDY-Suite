import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import type { Actor, Area } from "../shared.ts";
import { openStores } from "../server/tenants.ts";
import { jobs } from "../server/jobs.ts";
import { plan } from "../server/operator.ts";
import { findings, report } from "../server/analysis.ts";
import { change } from "../server/domain.ts";
const admin: Actor = { id: "ana", name: "Ana", role: "admin" };
const viewer: Actor = { id: "bia", name: "Bia", role: "viewer" };
const warehouse: Actor = {
  id: "dani",
  role: "wms",
  name: "Dani",
  tenant: "norte",
};
const command = "Abrir tarefas do relatório de riscos";
function setup() {
  const users = [admin, viewer, warehouse];
  const dbs = openStores(":memory:", users, "demo");
  const queue = jobs(dbs, users, true, (d, a, area, route, b) =>
    change(d, a, area, route, b, true),
  );
  return {
    queue,
    db: dbs.primary,
    dbs,
    close() {
      queue.close();
      dbs.close();
    },
  };
}
test("Triagem EAI respeita o perfil e não reenvia mensagens", () => {
  const lab = setup();
  try {
    const ask = (actor: Actor) => plan(lab.db, actor, "Diagnóstico da fila EAI", true)!;
    lab.db.exec("DELETE FROM exchange_destination; DELETE FROM exchange_queue");
    assert.match(ask(admin).answer, /Sem mensagens/);
    const put = lab.db.prepare("INSERT INTO exchange_queue(company,branch,ref,payload,state,at) VALUES('01','01',?,'{}',?,1)");
    for (const state of ["confirmed", "queued", "offline", "unknown"]) put.run(state, state);
    const result = ask(admin);
    assert.equal(result.action, undefined);
    assert.match(result.answer, /3 pendente/);
    assert.equal(result.evidence?.items.length, 3);
    assert.match(result.evidence!.items[0], /recibo/);
    assert.equal(ask(viewer).evidence, undefined);
    assert.equal(ask(warehouse).evidence, undefined);
    assert.deepEqual(ask(admin), result);
  } finally { lab.close(); }
});
test("Avaliação de recuperação de documentação em 14 consultas e 3 recusas", () => {
  const lab = setup();
  try {
    const cases: [Area, string][] = [
      ["hub", "Como funcionam as tarefas?"],
      ["hub", "Guia de riscos"],
      ["sales", "Como criar pedido de venda?"],
      ["lab", "Como conferir SC5 e SC6 no inspetor?"],
      ["batches", "Como devolver parcelas?"],
      ["fiscal", "Como importar XML da nota fiscal?"],
      ["tms", "Como registrar o rastreio da remessa?"],
      ["wms", "Como reservar e separar no estoque?"],
      ["bi", "Como usar os indicadores?"],
      ["ops", "Como restaurar o backup?"],
      ["industry", "Como funciona o MRP na indústria?"],
      ["exchange", "Como reprocessar mensagem EAI?"],
      ["exchange", "Como aprovar uma compra no Flow?"],
      ["scenario", "Como funciona o percurso da simulação?"],
    ];
    for (const [area, text] of cases) {
      const result = plan(lab.db, admin, text, true)!;
      assert.equal(result.links[0]?.area, area, text);
      assert.match(result.answer, /Fonte · docs\//);
      assert.equal(result.action, undefined);
    }
    for (const [actor, text] of [
      [viewer, "Guia do Protheus"],
      [warehouse, "Guia de backup"],
      [admin, "Guia de futebol"],
    ] as const) {
      const r = plan(lab.dbs.forActor(actor), actor, text, true)!;
      assert.deepEqual(r.links, []);
      assert.equal(r.action, undefined);
    }
  } finally {
    lab.close();
  }
});
test("A memória pertence à conta e à empresa e não preenche ações", () => {
  const { queue, db, dbs, close } = setup();
  try {
    const ask = (a: Actor, text: string) =>
      queue.prepare(dbs.forActor(a), a, { text });
    ask(admin, "Lembrar PV-00002");
    assert.match(ask(admin, "Retomar pedido")!.answer, /PV-00002/);
    assert.match(
      ask({ ...admin, tenant: "norte" }, "Retomar pedido")!.answer,
      /Nenhum pedido/,
    );
    assert.match(
      ask({ ...admin, id: "outro" }, "Retomar pedido")!.answer,
      /Nenhum pedido/,
    );
    assert.equal(
      queue.prepare(db, admin, { text: "Reservar esse pedido" })?.proposal,
      undefined,
    );
    ask(admin, "Esquecer contexto");
    assert.match(ask(admin, "Retomar pedido")!.answer, /Nenhum pedido/);
  } finally {
    close();
  }
});
test("O diagnóstico respeita o escopo e exige confirmação da conta proprietária", async () => {
  const { queue, db, close } = setup();
  try {
    const count = () =>
      Number(
        db
          .prepare(
            "SELECT COUNT(*) n FROM tasks WHERE source LIKE 'Diagnóstico %'",
          )
          .get()?.n,
      );
    db.exec("UPDATE products SET stock=reserved WHERE id=1");
    const stock = findings(db, warehouse);
    assert.equal(stock.length, 1);
    assert.equal(stock[0].area, "wms");
    const title = report(db, admin).answer;
    assert.match(title, /atraso/);
    assert.match(title, /nota de/);
    assert.match(title, /Repor/);
    assert.equal(
      queue.prepare(db, viewer, { text: command })?.proposal,
      undefined,
    );
    assert.equal(
      queue.prepare(db, admin, { text: "Relatório de riscos" })?.proposal,
      undefined,
    );
    const first = queue.prepare(db, admin, { text: command })!.proposal!;
    assert.equal(count(), 0);
    assert.throws(() => queue.confirm(db, viewer, { id: first.id }, false));
    queue.confirm(db, admin, { id: first.id }, false);
    queue.confirm(db, admin, { id: first.id }, false);
    for (
      let n = 0;
      n < 100 && queue.history(db, admin)[0].state === "queued";
      n++
    )
      await sleep(40);
    assert.equal(queue.history(db, admin)[0].state, "done");
    assert.equal(count(), 4);
    assert.equal(
      Number(
        db.prepare("SELECT count(*) n FROM audit WHERE route='diagnose'").get()
          ?.n,
      ),
      4,
    );
    assert.equal(
      queue.prepare(db, admin, { text: command })?.proposal,
      undefined,
    );
  } finally {
    close();
  }
});
test("Mudança após a proposta interrompe o lote inteiro", async () => {
  const { queue, db, close } = setup();
  try {
    const proposal = queue.prepare(db, admin, { text: command })!.proposal!;
    db.exec("UPDATE tms_shipments SET dueAt=9999999999999");
    queue.confirm(db, admin, { id: proposal.id }, false);
    for (
      let n = 0;
      n < 100 && queue.history(db, admin)[0].state === "queued";
      n++
    )
      await sleep(40);
    assert.equal(queue.history(db, admin)[0].state, "error");
    assert.equal(
      db.prepare("SELECT 1 FROM tasks WHERE source LIKE 'Diagnóstico %'").get(),
      undefined,
    );
  } finally {
    close();
  }
});
test("MCP inicia por stdio, responde a consultas e recusa alterações e campos extras", () => {
  const records = [
    {
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "teste", version: "1" },
      },
    },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    {
      id: 3,
      method: "tools/call",
      params: { name: "pedido", arguments: { numero: 1 } },
    },
    {
      id: 4,
      method: "tools/call",
      params: { name: "guia", arguments: { texto: "estoque" } },
    },
    { id: 5, method: "tools/call", params: { name: "riscos", arguments: {} } },
    {
      id: 6,
      method: "tools/call",
      params: { name: "confirmar", arguments: {} },
    },
    {
      id: 7,
      method: "tools/call",
      params: { name: "pedido", arguments: { numero: 1, role: "admin" } },
    },
  ];
  const r = spawnSync(process.execPath, ["scripts/mcp.ts"], {
    input:
      records.map((o) => JSON.stringify({ jsonrpc: "2.0", ...o })).join("\n") +
      "\n",
    timeout: 30000,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  const replies = r.stdout
    .trim()
    .split("\n")
    .map((v) => JSON.parse(v));
  assert.equal(replies.length, 7);
  assert.equal(replies[0].result.protocolVersion, "2025-11-25");
  assert.deepEqual(
    replies[1].result.tools.map((x: { name: string }) => x.name),
    ["guia", "riscos", "pedido"],
  );
  assert.match(replies[2].result.content[0].text, /PV-00001/);
  assert.match(replies[3].result.content[0].text, /Fonte/);
  assert.match(replies[4].result.content[0].text, /atraso/);
  assert.equal(replies[5].error.code, -32602);
  assert.equal(replies[6].error.code, -32602);
});
import * as hub from "../server/hub.ts";
test("O mesmo escopo permite abrir, consultar e concluir tarefas de Indústria e Flow", () => {
  const { db, close } = setup();
  try {
    for (const [role, area] of [
      ["wms", "industry"],
      ["sales", "exchange"],
      ["lab", "exchange"],
      ["tms", "batches"],
    ] as const) {
      const actor = { ...admin, role };
      const { id } = hub.write(db, actor, "task", {
        title: "Conferir lote",
        area,
      });
      assert.ok(hub.overview(db, actor, {}).tasks.some((t) => t.id === id));
      assert.throws(() => hub.write(db, viewer, "finish", { id, version: 1 }));
      assert.throws(() =>
        hub.write(db, { ...actor, role: "fiscal" }, "finish", {
          id,
          version: 1,
        }),
      );
      assert.deepEqual(hub.write(db, actor, "finish", { id, version: 1 }), {
        id,
      });
      assert.throws(() => hub.write(db, actor, "finish", { id, version: 1 }));
      assert.throws(() =>
        hub.write(db, actor, "task", { title: "Título", area: "hub" }),
      );
    }
    assert.throws(() =>
      hub.write(db, admin, "task", { title: "Bloqueado", area: "cases" }),
    );
    assert.throws(() =>
      hub.write(db, viewer, "task", { title: "Bloqueado", area: "industry" }),
    );
    const { id } = hub.write(db, admin, "task", {
      title: "Gestão",
      area: "hub",
    });
    assert.throws(() => hub.write(db, warehouse, "finish", { id, version: 1 }));
    assert.deepEqual(hub.write(db, admin, "finish", { id, version: 1 }), {
      id,
    });
  } finally {
    close();
  }
});
