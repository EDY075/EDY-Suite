import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { Actor } from "../shared.ts";
import { openStores } from "../server/tenants.ts";
import * as exchange from "../server/exchange.ts";
import { form, decision } from "../totvs/flow/bridge.ts";

const file = (name: string) =>
  readFileSync(new URL("../totvs/flow/" + name, import.meta.url), "utf8");
const example = JSON.parse(file("fluig.example.json"));
const xml = file("compras.bpmn");
type DiagramNode = { "@id": string; incoming?: string[]; outgoing?: string[] };
type Edge = {
  "@id": string;
  "@sourceRef": string;
  "@targetRef": string;
  conditionExpression?: { "#text": string };
};
const array = (v: string) =>
  [
    "startEvent",
    "userTask",
    "serviceTask",
    "endEvent",
    "exclusiveGateway",
    "incoming",
    "outgoing",
    "flowNodeRef",
    "waypoint",
  ].includes(v);

test("BPMN de compras · DI completo, referências recíprocas, raias e condições", () => {
  assert.equal(XMLValidator.validate(xml), true);
  const defs = new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    attributeNamePrefix: "@",
    isArray: array,
  }).parse(xml).definitions;
  const p = defs.process;
  const plane = defs.BPMNDiagram.BPMNPlane;
  assert.equal(p["@isExecutable"], "false");
  assert.equal(p["@id"], example.process);
  assert.equal(plane["@bpmnElement"], p["@id"]);
  const nodes: DiagramNode[] = [
    ...p.startEvent,
    ...p.userTask,
    ...p.serviceTask,
    ...p.exclusiveGateway,
    ...p.endEvent,
  ];
  const edges: Edge[] = p.sequenceFlow;
  const lanes: { "@id": string; flowNodeRef: string[] }[] = p.laneSet.lane;
  assert.equal(lanes.length, 4);
  const ids = nodes.map((n) => n["@id"]);
  assert.deepEqual(lanes.flatMap((l) => l.flowNodeRef).sort(), [...ids].sort());
  const shapeIds = [...ids, ...lanes.map((l) => l["@id"])];
  const edgeIds = edges.map((e) => e["@id"]);
  assert.equal(
    new Set([...shapeIds, ...edgeIds]).size,
    shapeIds.length + edgeIds.length,
  );
  const shapes: {
    "@bpmnElement": string;
    Bounds: { "@width": string; "@height": string };
  }[] = plane.BPMNShape;
  const lines: { "@bpmnElement": string; waypoint: object[] }[] =
    plane.BPMNEdge;
  assert.deepEqual(
    shapes.map((s) => s["@bpmnElement"]).sort(),
    shapeIds.sort(),
  );
  assert.deepEqual(lines.map((e) => e["@bpmnElement"]).sort(), edgeIds.sort());
  assert.ok(
    shapes.every((s) => +s.Bounds["@width"] > 0 && +s.Bounds["@height"] > 0),
  );
  assert.ok(lines.every((e) => e.waypoint.length >= 2));
  for (const e of edges) {
    assert.ok(
      nodes
        .find((n) => n["@id"] === e["@sourceRef"])
        ?.outgoing?.includes(e["@id"]),
    );
    assert.ok(
      nodes
        .find((n) => n["@id"] === e["@targetRef"])
        ?.incoming?.includes(e["@id"]),
    );
  }
  const conditions = Object.fromEntries(
    edges.map((e) => [e["@id"], e.conditionExpression?.["#text"]]),
  );
  assert.equal(conditions.OverLimit, "cents > 500000");
  assert.equal(conditions.WithinLimit, "cents <= 500000");
  assert.equal(conditions.ConfirmationLost, "state = 'unknown'");
  assert.equal(conditions.Offline, "state = 'offline'");
  assert.equal(conditions.Receipt, "state = 'confirmed'");
  const seen = new Set(["Start"]);
  for (const id of seen)
    for (const e of edges)
      if (e["@sourceRef"] === id) seen.add(e["@targetRef"]);
  assert.deepEqual([...seen].sort(), ids.sort());
});

const requester: Actor = { id: "vendas", role: "sales", name: "Vendas" };
const manager: Actor = { id: "gestao", role: "admin", name: "Gestão" };
const finance: Actor = { id: "financeiro", role: "admin", name: "Financeiro" };
const data = {
  supplier: "Oficina Industrial Sul",
  company: "01",
  branch: "01",
  cents: 720000,
  center: "PCP",
};
test("Flow · contrato local, dupla aprovação, indisponibilidade e confirmação perdida", () => {
  const stores = openStores(
    ":memory:",
    [requester, manager, finance],
    "sandbox",
  );
  const db = stores.primary;
  const board = () => exchange.read(db, manager, "board", {});
  try {
    exchange.write(db, requester, "request", data);
    const request = board().requests[0];
    const { decisions, expectedMessage, ...envelope } = example;
    assert.deepEqual(form(request), envelope);
    assert.throws(() => decision(request, "01:02:SC-0001", decisions[0]));
    assert.throws(() =>
      decision(request, envelope.correlation, {
        ...decisions[0],
        actor: "admin",
      }),
    );
    const first = decision(request, envelope.correlation, decisions[0]);
    exchange.write(db, manager, first.route, first.body);
    assert.equal(board().queue.length, 0);
    const next = board().requests[0];
    assert.throws(() => decision(next, envelope.correlation, decisions[0]));
    const second = decision(next, envelope.correlation, decisions[1]);
    assert.throws(() => exchange.write(db, manager, second.route, second.body));
    exchange.write(db, finance, second.route, second.body);
    assert.deepEqual(board().queue[0].packet, expectedMessage);
    const send = (mode: string) => {
      const { id, version } = board().queue[0];
      exchange.write(db, manager, "deliver", { id, version, mode });
      return board().queue[0];
    };
    assert.equal(send("offline").receipt, null);
    const lost = send("lost");
    assert.equal(lost.state, "unknown");
    assert.ok(lost.receipt);
    const recovered = send("normal");
    assert.equal(recovered.receipt, lost.receipt);
    assert.equal(recovered.state, "confirmed");
    assert.equal(recovered.attempts, 3);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM exchange_destination").get()?.n,
      1,
    );
  } finally {
    stores.close();
  }
});
test("Flow · limite inclusivo e recusa motivada nas duas alçadas", () => {
  const stores = openStores(
    ":memory:",
    [requester, manager, finance],
    "sandbox",
  );
  const db = stores.primary;
  const board = () => exchange.read(db, manager, "board", {});
  try {
    exchange.write(db, requester, "request", { ...data, cents: 500000 });
    exchange.write(db, manager, "approve", { id: 1, version: 1 });
    assert.equal(board().requests[0].state, "approved");
    for (const step of ["manager", "finance"]) {
      const { id } = exchange.write(db, requester, "request", {
        ...data,
        cents: 500001,
      });
      if (step === "finance")
        exchange.write(db, manager, "approve", { id, version: 1 });
      const current = board().requests[0];
      const { correlation } = form(current);
      const reject = { step, version: current.version, action: "reject" };
      assert.throws(() => decision(current, correlation, reject));
      const req = decision(current, correlation, {
        ...reject,
        reason: "Revisar quantidade",
      });
      exchange.write(
        db,
        step === "finance" ? finance : manager,
        req.route,
        req.body,
      );
      assert.equal(board().requests[0].state, "rejected");
    }
    assert.equal(board().queue.length, 1);
  } finally {
    stores.close();
  }
});
