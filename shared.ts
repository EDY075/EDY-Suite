export type Area =
  | "lab"
  | "sales"
  | "wms"
  | "tms"
  | "fiscal"
  | "bi"
  | "hub"
  | "batches"
  | "ops"
  | "industry"
  | "exchange"
  | "cases"
  | "scenario";
export type Role =
  | "admin"
  | "manager"
  | "finance"
  | "lab"
  | "sales"
  | "wms"
  | "tms"
  | "fiscal"
  | "viewer";
export type Actor = { id: string; name: string; role: Role; tenant?: string };
export type Api = <T>(path: string, data?: unknown, key?: string) => Promise<T>;
export type Props = {
  api: Api;
  actor: Actor;
  canWrite: boolean;
  tick: number;
  notify: (msg: string) => void;
  navigate: (area: Area, id?: number) => void;
  demo: boolean;
  simulation: boolean;
  consult: (q: string) => void;
};
export type Product = {
  id: number;
  sku: string;
  name: string;
  location: string;
  stock: number;
  reserved: number;
  cents: number;
  version: number;
};
export type Order = {
  id: number;
  customer: string;
  city: string;
  productId: number;
  qty: number;
  unitCents: number;
  status:
    "confirmed" | "reserved" | "picked" | "shipped" | "delivered" | "cancelled";
  version: number;
  createdAt: number;
  updatedAt: number;
};
export class Problem extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export const money = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const date = (t: number) =>
  new Date(t).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export const orderNo = (id: number) => "PV-" + String(id).padStart(5, "0");
export const err = (e: unknown) =>
  e instanceof Error ? e.message : "Falha na operação.";

export const areas: Area[] = [
  "hub",
  "sales",
  "batches",
  "lab",
  "wms",
  "fiscal",
  "tms",
  "bi",
  "ops",
  "scenario",
  "industry",
  "exchange",
  "cases",
];
export const allowed = (r: Role, a: Area) =>
  r === "admin" ||
  a === "hub" ||
  r === a ||
  (a === "industry" && r === "wms") ||
  (a === "exchange" && ["sales", "lab", "manager", "finance"].includes(r)) ||
  (a === "batches" && (r === "sales" || r === "tms")) ||
  (r === "viewer" &&
    a !== "lab" &&
    a !== "ops" &&
    a !== "cases" &&
    a !== "exchange" &&
    a !== "scenario");
export const stageName: Record<Order["status"], string> = {
  confirmed: "Confirmado",
  reserved: "Reservado",
  picked: "Separado",
  shipped: "Em trânsito",
  delivered: "Entregue",
  cancelled: "Cancelado",
};
export const areaName: Record<Area, string> = {
  hub: "Central",
  sales: "Pedidos",
  lab: "Protheus Lab",
  wms: "Warehouse",
  fiscal: "Fiscal",
  tms: "Logística",
  bi: "Intelligence",
  batches: "Pedidos agrupados",
  ops: "Monitoramento",
  industry: "Indústria",
  exchange: "Flow e EAI",
  cases: "Simulações",
  scenario: "Ecossistema",
};
