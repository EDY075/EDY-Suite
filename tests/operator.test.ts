import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { openStores, modules, atomic } from "../server/tenants.ts";
import * as hub from "../server/hub.ts";
import { plan } from "../server/operator.ts";
import { areas, type Actor, type Role } from "../shared.ts";

const admin: Actor = { id: "maria", name: "Maria", role: "admin" };
function setup(t: TestContext) {
  const s = openStores(":memory:", [admin], "sandbox");
  t.after(() => s.close());
  const db = s.primary;
  const ask = (text: string, role: Role = "admin", context?: number) =>
    plan(db, { ...admin, role }, text, true, context);
  function run(text: string) {
    const p = ask(text);
    assert.ok(p?.action, text + " · " + p?.answer);
    const { area, route, body } = p.action;
    if (area === "ops" || area === "cases")
      throw Error("Consulta não pode gerar comando de alteração");
    return atomic(db, () =>
      (area === "hub" ? hub : modules[area]).write(db, admin, route, body),
    ) as { id: number };
  }
  return { db, ask, run };
}
test("Operador · consulta e prepara ações sem gravar, respeitando perfil e contexto", (t) => {
  const { db, ask } = setup(t);
  const start = db.prepare("SELECT total_changes() n").get()?.n;
  assert.deepEqual(
    ask("O que você pode fazer?")?.links.map((l) => l.area),
    areas,
  );
  assert.equal(ask("Abrir estoque")?.links[0].area, "wms");
  assert.equal(ask("Mostrar o painel de logística")?.links[0].area, "tms");
  assert.equal(ask("Abrir este pedido", "sales", 2)?.links[0].id, 2);
  assert.equal(ask("Reservar este pedido", "wms", 3)?.action?.body.id, 3);
  assert.equal(ask("Reservar PV-00002", "wms", 3)?.action?.body.id, 2);
  assert.equal(ask("Abrir pedido 99999")?.links[0].id, undefined);
  assert.equal(ask("Saldo do COL-100"), undefined);
  assert.equal(ask("Abrir monitoramento", "viewer")?.links.length, 0);
  assert.equal(
    ask("Criar tarefa em Fiscal: revisar documentos", "wms")?.action,
    undefined,
  );
  assert.equal(
    ask("Devolver 1 do PV-00011: avaria na caixa", "sales")?.action,
    undefined,
  );
  assert.equal(ask("Simular PV-00001 no Protheus", "wms")?.action, undefined);
  assert.equal(ask("Reservar PV-00001", "viewer")?.action, undefined);
  assert.equal(plan(db, admin, "Iniciar percurso", false)?.action, undefined);
  assert.equal(db.prepare("SELECT total_changes() n").get()?.n, start);
});
test("Operador · venda, estoque, recibo, despacho, incidente e entrega usam comandos do domínio", (t) => {
  const { ask, run } = setup(t);
  run("Criar pedido: Loja Sul, Recife, 2 COL-100");
  run("Criar pedido agrupado: Loja Sul, Recife, 2 COL-100, 1 LEI-200");
  run("Cancelar pedido 2");
  run("Receber 5 COL-100: reposição semanal");
  run("Liberar reserva PV-00005");
  run("Simular PV-00001 no Protheus");
  run("Reservar PV-00001");
  assert.ok(!ask("Reservar PV-00001")?.action);
  run("Separar PV-00001");
  run("Despachar PV-00001 via Expresso, rastreio BR-82, prazo 2 dias");
  run("Registrar ocorrência PV-00001: atraso na rota");
  assert.match(ask("Minhas tarefas", "tms")!.answer, /PV-00001/);
  run("Confirmar entrega PV-00001: recebido por Ana");
  run("Devolver 1 do PV-00011: embalagem avariada");
});
test("Operador · tarefas e notas têm identificação e versão", (t) => {
  const { ask, run } = setup(t);
  const title = "Revisar fatura do dia";
  const task = run("Criar tarefa em Fiscal: " + title);
  assert.ok(ask("Minhas tarefas", "fiscal")?.answer.includes(title));
  assert.ok(
    ask("Buscar tarefas sobre fatura", "fiscal")?.answer.includes(title),
  );
  assert.ok(ask("Abrir tarefa " + task.id, "fiscal")?.answer.includes(title));
  assert.ok(!ask("Tarefas de logística")?.answer.includes(title));
  assert.ok(!ask("Minhas tarefas", "tms")?.answer.includes(title));
  assert.ok(!ask("Concluir tarefa " + task.id, "sales")?.action);
  run("Concluir tarefa " + task.id);
  assert.ok(!ask("Concluir tarefa " + task.id)?.action);
  run("Vincular NF-e 4102 ao PV-00003");
  run("Encaminhar NF-e 4102: divergência de quantidade");
  run("Conferir NF-e 4103");
});
test("Operador · percurso em andamento exige transição própria", (t) => {
  const { db, ask, run } = setup(t);
  const { id } = run("Iniciar percurso com atraso");
  run("Avançar percurso " + id);
  const pv = db
    .prepare("SELECT orderId FROM scenario_runs WHERE id=?")
    .get(id)!.orderId;
  const guard = ask("Reservar pedido " + pv);
  assert.ok(!guard?.action);
  assert.equal(guard?.links[0].run, id);
});
test("Operador · comandos ambíguos ou incompletos nunca propõem escrita", (t) => {
  const { ask } = setup(t);
  for (const text of [
    "Não reservar PV-00001",
    "Reservar PV-00001 e 2",
    "Reservar 2 do PV-00001",
    "Reservar PV-00001 e cancelar",
    "Reservar PV-00001 e PV-00002",
    "Reservar PV inválido",
    "Cancelar entrega do PV-00001",
    "Cancelar tarefa do PV-00001",
    "Cancelar PV-00001 se aprovado",
    "Receber 2 COL-100 e 4 LEI-200: depósito",
    "Iniciar percurso sem atraso",
    "Confirmar entrega do PV-00009: não entregue",
    "Confirmar entrega PV-00009",
    "Despachar PV-00007",
    "Conferir NF-e 4102",
    "Enviar PV-00001 ao Connect",
    "Cancelar PV-99999",
    "Importar XML",
    "Avançar percurso",
    "Simular pedido 1 empresa 02",
  ]) {
    assert.ok(!ask(text, "admin", 1)?.action, text);
  }
});
test("Cadastro, mapeamento, importações e relatórios seguem o perfil", (t) => {
  const { db, ask, run } = setup(t);
  run("Cadastrar produto: LEI-451; Leitor óptico; B-02; 178,50; 12");
  assert.equal(
    db.prepare("SELECT cents FROM products WHERE sku='LEI-451'").get()?.cents,
    17850,
  );
  run("Mapear PV-00001 empresa 01 filial 01 cliente C001 loja 01 produto P100");
  assert.equal(
    db
      .prepare(
        "SELECT product FROM lab_products WHERE sku='COL-100' AND company='01' AND branch='01'",
      )
      .get()?.product,
    "P100",
  );
  assert.equal(ask("Importar XML")?.links[0].source, "xml");
  assert.equal(ask("Importar CRM", "viewer")?.links.length, 0);
  assert.equal(ask("Exportar relatório de 30 dias")?.links[0].days, 30);
  assert.equal(ask("Abrir estoque")?.show, true);
});
