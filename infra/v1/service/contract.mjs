const code = /^[A-Za-z0-9]{1,8}$/;
const reference = /^[A-Za-z0-9:._-]{1,96}$/;
const valid = (value, pattern) =>
  typeof value === "string" && pattern.test(value);
export function scope(data) {
  if (
    !valid(data?.company, code) ||
    !valid(data?.branch, code) ||
    !valid(data?.key, reference)
  )
    return null;
  return [data.company, data.branch, data.key];
}

export function event(data) {
  const id = scope(data);
  if (
    !id ||
    !["version", "company", "branch", "key", "kind", "cents"].every((k) =>
      Object.hasOwn(data, k),
    ) ||
    Object.keys(data).length !== 6 ||
    data.version !== 1 ||
    !["purchase", "sale"].includes(data.kind) ||
    !Number.isSafeInteger(data.cents) ||
    data.cents < 1
  )
    return null;
  return [...id, data.kind, data.cents];
}

export function saleFromLab(payload) {
  return {
    version: 1,
    company: payload.empresa,
    branch: payload.filial,
    key: payload.origem,
    kind: "sale",
    cents: payload.totalCentavos,
  };
}
