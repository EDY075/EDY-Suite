import http from "k6/http";
import { check } from "k6";
import exec from "k6/execution";
const secret = open("/run/secrets/client").trim();
export const options = {
  scenarios: {
    replay: {
      executor: "shared-iterations",
      vus: 5,
      iterations: 100,
      maxDuration: "60s",
    },
  },
  thresholds: {
    checks: ["rate==1"],
    http_req_failed: ["rate==0"],
    "http_req_duration{operation:accept}": ["p(95)<1000"],
  },
};
export function setup() {
  const res = http.post(
    "http://identity:8080/realms/edy/protocol/openid-connect/token",
    {
      client_id: "suite",
      client_secret: secret,
      grant_type: "client_credentials",
    },
  );
  if (res.status !== 200) throw new Error("Sem credencial de ensaio.");
  return { token: res.json("access_token"), prefix: "k6-" + Date.now() + "-" };
}
export default function run(data) {
  const body = JSON.stringify({
    version: 1,
    company: "QA",
    branch: "01",
    key: data.prefix + exec.scenario.iterationInTest,
    kind: "sale",
    cents: 150000,
  });
  const post = () =>
    http.post("http://bridge:3000/events", body, {
      headers: {
        Authorization: "Bearer " + data.token,
        "Content-Type": "application/json",
      },
      tags: { operation: "accept" },
    });
  const one = post(),
    two = post();
  check(one, {
    "evento aceito": (r) => r.status === 202 && r.json("duplicate") === false,
  });
  check(two, {
    "mesmo evento no reenvio": (r) =>
      r.status === 202 &&
      r.json("duplicate") === true &&
      r.json("id") === one.json("id"),
  });
}
