import { orderNo } from "../shared.ts";
export function routeParams() {
  return new URLSearchParams(location.hash.split("?")[1]);
}
export function selectedId() {
  const id = Number(routeParams().get("pv"));
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}
export function selectedOrder() {
  const id = selectedId();
  return id ? orderNo(id) : "";
}
