import React, {
  useState,
  useEffect,
  lazy,
  Suspense,
  useRef,
  useCallback,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Box,
  Layers3,
  Network,
  Activity,
  Factory,
  Workflow,
  FlaskConical,
  ShieldCheck,
  Truck,
  FileCheck2,
  ChartNoAxesCombined,
  PanelsTopLeft,
  PanelLeft,
  ReceiptText,
  Blocks,
  Search,
  Menu,
  X,
  LogOut,
  RefreshCw,
} from "lucide-react";
import {
  areas,
  areaName,
  allowed,
  err,
  type Actor,
  type Api,
  type Area,
  type Props,
} from "../shared.ts";
import { Hub, Assistant } from "./portal";
import { selectedId } from "./reference";
import "./style.css";
import { ThemePicker } from "./theme";
import { useJobs } from "./copilot";
const screens = {
  hub: Hub,
  industry: lazy(() => import("./industry")),
  exchange: lazy(() => import("./exchange")),
  cases: lazy(() => import("./cases")),
  scenario: lazy(() => import("./scenario")),
  batches: lazy(() => import("./batches")),
  ops: lazy(() => import("./ops")),
  lab: lazy(() => import("./lab")),
  sales: lazy(() => import("./sales")),
  wms: lazy(() => import("./wms")),
  tms: lazy(() => import("./tms")),
  fiscal: lazy(() => import("./fiscal")),
  bi: lazy(() => import("./bi")),
};
const icons = {
  hub: PanelsTopLeft,
  industry: Factory,
  exchange: Workflow,
  cases: FlaskConical,
  scenario: Network,
  batches: Layers3,
  ops: Activity,
  sales: ReceiptText,
  lab: Blocks,
  wms: Box,
  tms: Truck,
  fiscal: FileCheck2,
  bi: ChartNoAxesCombined,
};
type Session = { actor: Actor; demo: boolean; simulation: boolean };
let account = "";
function resetView() {
  account = "";
  document.documentElement.style.visibility = "hidden";
  history.replaceState(null, "", location.pathname);
  location.reload();
}
function notifyTabs() {
  localStorage.setItem("edy-auth-change", crypto.randomUUID());
}
const api: Api = async (path, data, key) => {
  if (import.meta.env.MODE === "showcase")
    return (await import("./public-demo")).request(path, data, key);
  const headers: Record<string, string> = {};
  if (account && path !== "/auth/login") headers["X-EDY-Actor"] = account;
  if (data !== undefined) {
    headers["Content-Type"] = "application/json";
    headers["Idempotency-Key"] = key || crypto.randomUUID();
  }
  const response = await fetch("/api" + path, {
    headers,
    method: data === undefined ? "GET" : "POST",
    body: JSON.stringify(data),
  });
  if (response.ok && account)
    window.dispatchEvent(new Event("session-activity"));
  if (response.status === 401 && account && path !== "/auth/login")
    window.dispatchEvent(new Event("expired"));
  const json = await response.json();
  if (!response.ok) throw Error(json.message || "Serviço indisponível.");
  return json;
};
const current = () =>
  areas.find((a) => a === location.hash.slice(1).split("?")[0]) || "hub";
function Brand() {
  return (
    <div className="brand">
      <svg className="mark" aria-hidden="true" viewBox="0 0 40 40">
        <rect width="40" height="40" rx="8" fill="var(--accent)" />
        <path
          fill="var(--on)"
          d="M7 7h26l-6 6H7Zm0 10h20l-6 6H7Zm0 10h16l6-6 5 5-7 7H7Z"
        />
      </svg>
      <span>
        <b>EDY</b> Suite
      </span>
    </div>
  );
}
function App() {
  const [session, set] = useState<Session>(),
    [problem, fail] = useState(""),
    [area, go] = useState<Area>(current),
    [routeKey, setRouteKey] = useState(location.hash),
    [tick, tock] = useState(0),
    [msg, show] = useState(""),
    [mobile, open] = useState(false),
    [slim, shrink] = useState(localStorage.rail === "1"),
    [assistant, ask] = useState(false);
  const [question, promptAssistant] = useState("");
  const timer = useRef<number>(0);
  const followed = useRef(selectedId());
  const [checking, check] = useState(true);
  const [options, configure] = useState({ oidc: false, totp: false }),
    [busy, wait] = useState(false);
  async function refresh() {
    const s = await api<Session>("/session");
    account = s.actor.id;
    set(s);
    fail("");
  }
  async function login(form: HTMLFormElement) {
    const values = new FormData(form);
    wait(true);
    fail("");
    try {
      await api("/auth/login", {
        token: String(values.get("key")).trim(),
        code: String(values.get("code") || "").trim() || undefined,
      });
      notifyTabs();
      await refresh();
    } catch (e) {
      fail(err(e));
    } finally {
      wait(false);
    }
  }
  async function logout() {
    try {
      await api("/auth/logout", {});
      notifyTabs();
      resetView();
    } catch (e) {
      notify("Não foi possível encerrar a sessão. Tente novamente.");
    }
  }
  useEffect(() => {
    async function inspect() {
      try {
        await refresh();
        if (
          import.meta.env.MODE !== "showcase" &&
          new URLSearchParams(location.search).get("auth") === "ready"
        ) {
          history.replaceState(null, "", location.pathname);
          notifyTabs();
        }
      } catch {
        try {
          configure(
            await api<{ oidc: boolean; totp: boolean }>("/auth/options"),
          );
        } catch {
          fail(
            "Serviço indisponível. Atualize a página para tentar novamente.",
          );
        }
        const hint = new URLSearchParams(location.search).get("auth");
        if (hint) {
          fail(
            hint === "denied"
              ? "A conta corporativa não foi autorizada. Confira seu perfil e o segundo fator."
              : "Acesso corporativo temporariamente indisponível.",
          );
          history.replaceState(null, "", location.pathname);
        }
      } finally {
        check(false);
      }
    }
    void inspect();
    const changed = (e: StorageEvent) => {
      if (import.meta.env.MODE !== "showcase" && e.key === "edy-auth-change")
        resetView();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("expired", resetView);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("expired", resetView);
    };
  }, []);
  useEffect(() => {
    if (!session || session.demo) return;
    let timeout: number;
    const activity = () => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(resetView, 15 * 60000 + 1000);
    };
    const checkTab = () => {
      if (document.visibilityState === "visible")
        void api<Session>("/session").catch(() => {});
    };
    activity();
    window.addEventListener("session-activity", activity);
    document.addEventListener("visibilitychange", checkTab);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("session-activity", activity);
      document.removeEventListener("visibilitychange", checkTab);
    };
  }, [session]);
  useEffect(() => {
    const handle = (e: HashChangeEvent) => {
      const previous = Number(
        new URLSearchParams(new URL(e.oldURL).hash.split("?")[1]).get("pv"),
      );
      if (selectedId()) followed.current = selectedId();
      else if (current() === "hub") followed.current = 0;
      else if (Number.isSafeInteger(previous) && previous > 0)
        followed.current = previous;
      go(current());
      setRouteKey(location.hash);
      tock((n) => n + 1);
      open(false);
      promptAssistant("");
      ask(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", handle);
    return () => window.removeEventListener("hashchange", handle);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") open(false);
      if (
        e.ctrlKey &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        ask(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    localStorage.rail = slim ? "1" : "0";
    document.title = areaName[area] + " · EDY Suite";
  }, [slim, area]);
  const notify = useCallback((s: string) => {
    show(s);
    tock((n) => n + 1);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => show(""), 3200);
  }, []);
  useEffect(() => {
    if (import.meta.env.MODE !== "showcase") return;
    const full = () =>
      notify(
        "A aba está sem espaço. As alterações serão perdidas ao recarregar.",
      );
    window.addEventListener("storage-full", full);
    return () => window.removeEventListener("storage-full", full);
  }, [notify]);
  const queue = useJobs(api, session?.actor.id, assistant, notify);
  if (checking)
    return (
      <main className="login">
        <p role="status">Verificando acesso…</p>
      </main>
    );
  if (!session && import.meta.env.MODE === "showcase")
    return (
      <main className="login">
        <section>
          <Brand />
          <h1>Não foi possível abrir a demonstração</h1>
          <p>Tente recarregar a página em uma nova aba.</p>
          <button className="btn" onClick={() => location.reload()}>
            Recarregar
          </button>
        </section>
      </main>
    );
  if (!session)
    return (
      <main className="login">
        <section>
          <Brand />
          <h1>Acesso à plataforma</h1>
          {options.oidc && (
            <a href="/api/auth/start" className="primary authLink">
              <ShieldCheck />
              Entrar com conta corporativa
            </a>
          )}
          <p>Use a chave individual fornecida pelo administrador.</p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void login(e.currentTarget);
            }}
          >
            <label>
              Chave de acesso
              <input
                type="password"
                autoComplete="current-password"
                name="key"
                required
              />
            </label>
            {options.totp && (
              <label>
                Código do autenticador
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="Se solicitado para sua conta"
                />
              </label>
            )}
            <button className="primary" disabled={busy}>
              {busy ? "Verificando…" : "Entrar"}
            </button>
            {problem && <p role="alert">{problem}</p>}
          </form>
        </section>
      </main>
    );
  const { actor, demo } = session;
  const navigate = (a: Area, id?: number) => {
    if (selectedId()) followed.current = selectedId();
    const ref = id || (a === "hub" ? followed.current : 0);
    location.hash = a + (ref ? "?pv=" + ref : "");
    open(false);
    promptAssistant("");
    ask(false);
  };
  const props: Props = {
    api,
    actor,
    demo,
    simulation: session.simulation,
    consult: (q) => {
      promptAssistant(q);
      ask(true);
    },
    navigate,
    tick,
    notify,
    canWrite: actor.role !== "viewer",
  };
  const Screen = screens[area];
  return (
    <div
      className={"shell" + (mobile ? " mobile" : "") + (slim ? " slim" : "")}
    >
      {mobile && (
        <button
          className="scrim"
          aria-label="Dispensar menu"
          onClick={() => open(false)}
        />
      )}
      <aside>
        <div className="logo">
          <Brand />
          <button
            aria-label="Fechar menu"
            className="only"
            onClick={() => open(false)}
          >
            <X />
          </button>
        </div>
        <nav aria-label="Produtos">
          {[
            ["Operação", ["scenario", ...areas.slice(0, 3)]],
            [
              "Aplicações",
              ["lab", "exchange", "industry", "wms", "fiscal", "tms", "bi"],
            ],
            ["Controle", ["ops", "cases"]],
          ].map(([title, items]) => (
            <React.Fragment key={String(title)}>
              {(items as Area[]).some((v) => allowed(actor.role, v)) && (
                <small>{String(title)}</small>
              )}
              {(items as Area[])
                .filter(
                  (v) =>
                    allowed(actor.role, v) &&
                    (session.simulation || !["scenario", "cases"].includes(v)),
                )
                .map((v) => {
                  const I = icons[v];
                  return (
                    <button
                      key={v}
                      title={areaName[v]}
                      aria-label={areaName[v]}
                      aria-current={area === v ? "page" : undefined}
                      onClick={() => navigate(v)}
                    >
                      <I />
                      <span>{areaName[v]}</span>
                    </button>
                  );
                })}
            </React.Fragment>
          ))}
        </nav>
        <div className="navBottom">
          {import.meta.env.MODE === "showcase" && (
            <button
              className="collapse"
              aria-label="Reiniciar simulação"
              title="Reiniciar simulação"
              onClick={() => {
                if (
                  confirm(
                    "Limpar os dados da simulação nesta aba e voltar ao início?",
                  )
                ) {
                  sessionStorage.removeItem("edy-suite-v4");
                  window.location.replace(location.pathname + "#scenario");
                  window.location.reload();
                }
              }}
            >
              <RefreshCw />
              <span>Reiniciar simulação</span>
            </button>
          )}
          <div className="service">
            <i />
            <div>
              {session.simulation
                ? area === "scenario" || area === "ops"
                  ? actor.tenant || "Matriz · São Paulo"
                  : "Simulação de funcionamento"
                : actor.tenant || "Ambiente autenticado"}
              <small>EDY Suite · 1.0 RC</small>
            </div>
          </div>
          <button
            className="collapse"
            aria-label={slim ? "Expandir menu" : "Recolher menu"}
            onClick={() => shrink(!slim)}
          >
            <PanelLeft />
            <span>Recolher menu</span>
          </button>
          {!demo && (
            <button aria-label="Sair" onClick={() => void logout()}>
              <LogOut />
              <span>Sair</span>
            </button>
          )}
        </div>
      </aside>
      <div className="work" inert={mobile}>
        <header className="bar">
          <button
            className="only"
            aria-label="Abrir menu"
            onClick={() => open(true)}
          >
            <Menu />
          </button>
          <div className="phone">
            <Brand />
          </div>
          <div className="crumb">
            EDY Suite
            <b>{areaName[area]}</b>
          </div>
          <button
            aria-label="Assistente"
            aria-keyshortcuts="Control+k"
            title="Pesquisar com o assistente"
            className="icon askBtn"
            onClick={() => ask(true)}
          >
            <Search />
            {queue.count > 0 && (
              <i title="Execuções em andamento">{queue.count}</i>
            )}
          </button>
          <button
            className="icon"
            aria-label="Atualizar dados"
            title="Atualizar dados"
            onClick={() => notify("Atualizando dados")}
          >
            <RefreshCw />
          </button>
          <ThemePicker />
          <span className="avatar" title={actor.name}>
            {actor.name
              .split(" ")
              .map((w) => w[0])
              .slice(0, 2)
              .join("")}
          </span>
          <div className="who">
            {actor.name}
            <small>
              {actor.role === "admin"
                ? "Administração"
                : actor.role === "viewer"
                  ? "Somente leitura"
                  : actor.role === "manager"
                    ? "Gestão"
                    : actor.role === "finance"
                      ? "Financeiro"
                      : areaName[actor.role]}
            </small>
          </div>
        </header>
        <main>
          {allowed(actor.role, area) &&
          (session.simulation || !["scenario", "cases"].includes(area)) ? (
            <Suspense fallback={<p>Abrindo área…</p>}>
              <Screen {...props} key={routeKey} />
            </Suspense>
          ) : (
            <h1>Área restrita</h1>
          )}
        </main>
        {assistant && (
          <Assistant
            {...props}
            queue={queue}
            initial={question}
            close={() => {
              promptAssistant("");
              ask(false);
            }}
          />
        )}
        {msg && (
          <div role="status" className="toast">
            {msg}
          </div>
        )}
      </div>
    </div>
  );
}
if (import.meta.env.MODE === "showcase" && !location.hash)
  history.replaceState(null, "", "#scenario");
createRoot(document.getElementById("root")!).render(<App />);
