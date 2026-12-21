export const steps = [
  "crm",
  "enterprise",
  "connect",
  "protheus",
  "flow",
  "reserve",
  "pick",
  "fiscal",
  "ship",
  "tracking",
  "helpdesk",
  "deliver",
  "cash",
] as const;
export type Step = (typeof steps)[number];
export type Variant = "standard" | "retry" | "delay";
export type ScenarioEvent = {
  step: Step;
  at: number;
  title: string;
  detail: string;
  ref: string;
  failed?: boolean;
  payload?: Record<string, unknown>;
};
export type Run = {
  id: number;
  version: number;
  variant: Variant;
  customer: string;
  city: string;
  sku: string;
  product: string;
  qty: number;
  totalCents: number;
  orderId: number | null;
  next: Step | null;
  events: ScenarioEvent[];
  stock: number;
  available: number;
  reserved: number;
  receivedCents: number;
  tracking: string | null;
  ticket: string | null;
  invoice: string | null;
};
export type ScenarioOverview = {
  run: Run | null;
  history: {
    id: number;
    customer: string;
    next: Step | null;
    orderId: number | null;
    variant: Variant;
  }[];
};
