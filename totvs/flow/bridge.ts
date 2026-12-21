import { z } from "zod";
import type { Purchase } from "../../server/exchange.ts";
import { sc } from "../../server/exchange.ts";

const code = z.string().regex(/^[A-Z0-9]{1,8}$/);
const command = z.strictObject({
  step: z.enum(["manager", "finance"]),
  version: z.number().int().positive(),
  action: z.enum(["approve", "reject"]),
  reason: z.string().trim().min(4).max(160).optional(),
});

// Mapeamento interno. Identidade e autorização vêm da sessão da Suite.
export function form(request: Purchase) {
  const key = sc(request.id);
  return {
    contract: "edy.fluig.purchase.v1",
    simulation: true,
    process: "EdyPurchase",
    correlation: [
      code.parse(request.company),
      code.parse(request.branch),
      key,
    ].join(":"),
    formFields: {
      solicitacao: key,
      empresa: request.company,
      filial: request.branch,
      centroCusto: request.center,
      fornecedor: request.supplier,
      valorCentavos: String(request.cents),
    },
  };
}
export function decision(
  request: Purchase,
  correlation: string,
  input: unknown,
) {
  const d = command.parse(input);
  if (
    form(request).correlation !== correlation ||
    d.step !== request.state ||
    request.version !== d.version
  )
    throw Error("Etapa, empresa, filial ou versão divergente.");
  if ((d.action === "reject") !== !!d.reason)
    throw Error("O motivo é obrigatório e exclusivo da recusa.");
  return {
    route: d.action,
    body: {
      id: request.id,
      version: d.version,
      ...(d.reason ? { reason: d.reason } : {}),
    },
  };
}
