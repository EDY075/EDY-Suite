// Os limites abaixo pertencem ao contrato local, não ao dicionário de uma instalação.
export interface Receipt {
  schema: "edy.lab.v1";
  empresa: string;
  filial: string;
  origem: string;
  SC5: { C5_CLIENTE: string; C5_LOJACLI: string };
  SC6: [
    { C6_ITEM: "01"; C6_PRODUTO: string; C6_QTDVEN: number; C6_PRCVEN: string },
  ];
  valorUnitarioCentavos: number;
  totalCentavos: number;
}
export const sample: Receipt = {
  schema: "edy.lab.v1",
  empresa: "01",
  filial: "01",
  origem: "PV-00001",
  SC5: { C5_CLIENTE: "000001", C5_LOJACLI: "01" },
  SC6: [
    {
      C6_ITEM: "01",
      C6_PRODUTO: "PRD00001",
      C6_QTDVEN: 4,
      C6_PRCVEN: "375.00",
    },
  ],
  valorUnitarioCentavos: 37500,
  totalCentavos: 150000,
};
const code = /^[A-Z0-9]{1,8}$/;
const count = /^[1-9][0-9]{0,15}$/;
export const dictionary = [
  ["empresa", "Empresa", "Até 8 letras maiúsculas ou dígitos", code],
  ["filial", "Filial", "Até 8 letras maiúsculas ou dígitos", code],
  ["origem", "Pedido", "PV- e 5 a 16 dígitos", /^PV-(?!0+$)\d{5,16}$/],
  ["SC5.C5_CLIENTE", "Cliente", "Código com até 8 posições", code],
  ["SC5.C5_LOJACLI", "Loja", "Código com até 8 posições", code],
  ["SC6.C6_ITEM", "Item", "Parcela única de código 01", /^01$/],
  [
    "SC6.C6_PRODUTO",
    "Produto",
    "Até 30 letras maiúsculas, dígitos, ponto, hífen ou sublinhado",
    /^[A-Z0-9_.-]{1,30}$/,
  ],
  ["SC6.C6_QTDVEN", "Quantidade", "Inteiro positivo", count],
  [
    "SC6.C6_PRCVEN",
    "Preço de venda",
    "Reais com ponto e duas casas",
    /^(0|[1-9]\d{0,13})\.\d{2}$/,
  ],
  ["valorUnitarioCentavos", "Unitário", "Inteiro em centavos", count],
  ["totalCentavos", "Total", "Quantidade × unitário em centavos", count],
] as const;
export type Key = (typeof dictionary)[number][0];
export type Fields = Record<Key, string>;
export function flatten(receipt: Receipt): Fields {
  const item = receipt.SC6[0];
  return {
    empresa: receipt.empresa,
    filial: receipt.filial,
    origem: receipt.origem,
    "SC5.C5_CLIENTE": receipt.SC5.C5_CLIENTE,
    "SC5.C5_LOJACLI": receipt.SC5.C5_LOJACLI,
    "SC6.C6_ITEM": item.C6_ITEM,
    "SC6.C6_PRODUTO": item.C6_PRODUTO,
    "SC6.C6_QTDVEN": String(item.C6_QTDVEN),
    "SC6.C6_PRCVEN": item.C6_PRCVEN,
    valorUnitarioCentavos: String(receipt.valorUnitarioCentavos),
    totalCentavos: String(receipt.totalCentavos),
  };
}
function shape(source: unknown, template: unknown): boolean {
  if (Array.isArray(template))
    return (
      Array.isArray(source) &&
      source.length === 1 &&
      shape(source[0], template[0])
    );
  if (typeof template === "object" && template) {
    if (!source || typeof source !== "object" || Array.isArray(source))
      return false;
    return (
      Object.keys(source).length === Object.keys(template).length &&
      Object.entries(template).every(
        ([key, value]) =>
          Object.hasOwn(source, key) &&
          shape((source as Record<string, unknown>)[key], value),
      )
    );
  }
  return (
    typeof source === typeof template &&
    (typeof source === "number"
      ? Number.isSafeInteger(source)
      : typeof source === "string" && source.length <= 60)
  );
}
export function parseReceipt(json: string): Receipt {
  const value = JSON.parse(json);
  if (!shape(value, sample) || value.schema !== "edy.lab.v1")
    throw Error("Formato incompatível.");
  return value;
}
export function validate(f: Fields) {
  const errors = new Map<Key, string>();
  for (const [key, , hint, regex] of dictionary) {
    if (
      !regex.test(f[key]) ||
      (regex === count && !Number.isSafeInteger(Number(f[key])))
    )
      errors.set(key, hint);
  }
  const qty = Number(f["SC6.C6_QTDVEN"]);
  const price = Number(f.valorUnitarioCentavos);
  const expected = qty * price;
  if (
    !errors.has("valorUnitarioCentavos") &&
    !errors.has("SC6.C6_PRCVEN") &&
    BigInt(f["SC6.C6_PRCVEN"].replace(".", "")) !== BigInt(price)
  )
    errors.set(
      "SC6.C6_PRCVEN",
      "Preço diferente do valor unitário em centavos.",
    );
  if (!errors.has("SC6.C6_QTDVEN") && !errors.has("valorUnitarioCentavos")) {
    if (!Number.isSafeInteger(expected))
      errors.set("totalCentavos", "Total fora do intervalo seguro.");
    else if (Number(f.totalCentavos) !== expected)
      errors.set(
        "totalCentavos",
        "O total esperado é " + expected + " centavos.",
      );
  }
  return { errors, expected };
}
export function rebuild(f: Fields): Receipt {
  if (validate(f).errors.size) throw Error("Corrija as divergências.");
  return {
    schema: "edy.lab.v1",
    empresa: f.empresa,
    filial: f.filial,
    origem: f.origem,
    SC5: { C5_CLIENTE: f["SC5.C5_CLIENTE"], C5_LOJACLI: f["SC5.C5_LOJACLI"] },
    SC6: [
      {
        C6_ITEM: "01",
        C6_PRODUTO: f["SC6.C6_PRODUTO"],
        C6_QTDVEN: Number(f["SC6.C6_QTDVEN"]),
        C6_PRCVEN: f["SC6.C6_PRCVEN"],
      },
    ],
    valorUnitarioCentavos: Number(f.valorUnitarioCentavos),
    totalCentavos: Number(f.totalCentavos),
  };
}
