import { createInterface } from "node:readline";
import { z } from "zod";
import { openStores } from "../server/tenants.ts";
import { retrieve } from "../server/knowledge.ts";
import { report } from "../server/analysis.ts";
import { plan } from "../server/operator.ts";
import type { Actor } from "../shared.ts";

// Endpoint local de leitura. Não carrega credenciais nem bancos persistentes.
const actor: Actor = { id: "mcp", name: "Demonstração local", role: "viewer" };
const stores = openStores(":memory:", [actor], "demo");
const tools = {
  guia: {
    description: "Consulta orientações com fonte para o perfil de leitura.",
    schema: z.strictObject({ texto: z.string().trim().min(2).max(240) }),
  },
  riscos: {
    description:
      "Confere atrasos, falta de estoque e divergências fiscais da simulação.",
    schema: z.strictObject({}),
  },
  pedido: {
    description: "Localiza um pedido pelo número inteiro na simulação.",
    schema: z.strictObject({ numero: z.number().int().min(1).max(999999999) }),
  },
};
function call(params: unknown) {
  const { name, arguments: args } = z
    .strictObject({
      name: z.enum(["guia", "riscos", "pedido"]),
      arguments: z.unknown().optional(),
      _meta: z.unknown().optional(),
    })
    .parse(params);
  const db = stores.primary;
  if (name === "guia")
    return retrieve(actor, tools.guia.schema.parse(args).texto, true).answer;
  if (name === "pedido")
    return (
      plan(db, actor, "PV-" + tools.pedido.schema.parse(args).numero, true)
        ?.answer ?? "Pedido indisponível."
    );
  tools.riscos.schema.parse(args ?? {});
  return report(db, actor).answer;
}
let initialized = false;
let active = false;
const request = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number().int()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});
function reply(id: string | number | null, payload: object) {
  process.stdout.write(
    JSON.stringify({ jsonrpc: "2.0", id, ...payload }) + "\n",
  );
}
const fail = (id: string | number | null, code: number, message: string) =>
  reply(id, { error: { code, message } });
function processLine(line: string) {
  if (line.length > 16384) {
    fail(null, -32600, "Mensagem muito longa.");
    return;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    fail(null, -32700, "JSON inválido.");
    return;
  }
  if (
    raw &&
    typeof raw === "object" &&
    !("method" in raw) &&
    ("error" in raw || "result" in raw)
  )
    return;
  const parsed = request.safeParse(raw);
  if (!parsed.success) {
    fail(null, -32600, "Mensagem inválida.");
    return;
  }
  const { id, method, params } = parsed.data;
  if (id === undefined) {
    if (method === "notifications/initialized" && initialized) active = true;
    return;
  }
  if (method === "ping") return reply(id, { result: {} });
  if (method === "initialize" && !initialized) {
    const valid = z
      .object({
        protocolVersion: z.string(),
        capabilities: z.object({}),
        clientInfo: z.object({ name: z.string(), version: z.string() }),
      })
      .safeParse(params);
    if (!valid.success)
      return fail(id, -32602, "Indique a versão e o cliente.");
    initialized = true;
    return reply(id, {
      result: {
        protocolVersion: "2025-11-25",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "edy-suite-local", version: "1.0.0" },
        instructions:
          "Base isolada com dados de simulação. Todas as ferramentas são consultas.",
      },
    });
  }
  if (!active) return fail(id, -32600, "Conclua a inicialização.");
  if (method === "tools/list")
    return reply(id, {
      result: {
        tools: Object.entries(tools).map(([name, t]) => ({
          name,
          description: t.description,
          inputSchema: z.toJSONSchema(t.schema),
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      },
    });
  if (method === "tools/call") {
    try {
      return reply(id, {
        result: { content: [{ type: "text", text: call(params) }] },
      });
    } catch {
      return fail(id, -32602, "Ferramenta ou argumentos inválidos.");
    }
  }
  return fail(id, -32601, "Método indisponível.");
}
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
try {
  for await (const line of input) processLine(line);
} finally {
  stores.close();
}
