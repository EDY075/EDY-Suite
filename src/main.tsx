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
  Truck,
  FileCheck2,
  ChartNoAxesCombined,
  PanelsTopLeft,
  PanelLeft,
  ReceiptText,
  Blocks,
  Sun,
  Moon,
  Menu,
  X,
  LogOut,
  RefreshCw,
  ScanSearch,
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
const screens = {
  hub: Hub,
  lab: lazy(() => import("./lab")),
  sales: lazy(() => import("./sales")),
  wms: lazy(() => import("./wms")),
  tms: lazy(() => import("./tms")),
  fiscal: lazy(() => import("./fiscal")),
  bi: lazy(() => import("./bi")),
};
const icons = {
  hub: PanelsTopLeft,
  sales: ReceiptText,
  lab: Blocks,
  wms: Box,
  tms: Truck,
  fiscal: FileCheck2,
  bi: ChartNoAxesCombined,
};
type Session = { actor: Actor; demo: boolean };
let token = "";
const api: Api = async (path, data, key) => {
  const headers: Record<string, string> = token
    ? { Authorization: "Bearer " + token }
    : {};
  if (data !== undefined) {
    headers["Content-Type"] = "application/json";
    headers["Idempotency-Key"] = key || crypto.randomUUID();
  }
  const response = await fetch("/api" + path, {
    headers,
    method: data === undefined ? "GET" : "POST",
    body: JSON.stringify(data),
  });
  const json = await response.json();
  if (!response.ok) throw Error(json.message || "Serviço indisponível.");
  return json;
};
const current = () =>
  areas.find((a) => a === location.hash.slice(1).split("?")[0]) || "hub";
function Brand() {
  return (
    <div className="brand">
      <img width="29" height="29" alt="" src="/edy.svg" />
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
    [tick, tock] = useState(0),
    [msg, show] = useState(""),
    [mobile, open] = useState(false),
    [slim, shrink] = useState(localStorage.rail === "1"),
    [light, theme] = useState(localStorage.theme === "light"),
    [assistant, ask] = useState(false);
  const timer = useRef<number>(0);
  const followed = useRef(selectedId());
  const [checking, check] = useState(true);
  async function login(t: string) {
    token = t;
    try {
      set(await api<Session>("/session"));
      fail("");
    } catch (e) {
      token = "";
      if (t || err(e) !== "Informe uma chave de acesso válida.") fail(err(e));
    } finally {
      check(false);
    }
  }
  useEffect(() => {
    void login("");
    const handle = (e: HashChangeEvent) => {
      const previous = Number(
        new URLSearchParams(new URL(e.oldURL).hash.split("?")[1]).get("pv"),
      );
      if (selectedId()) followed.current = selectedId();
      else if (current() === "hub") followed.current = 0;
      else if (Number.isSafeInteger(previous) && previous > 0)
        followed.current = previous;
      go(current());
      tock((n) => n + 1);
      open(false);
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
    document.documentElement.classList.toggle("light", light);
    localStorage.theme = light ? "light" : "dark";
    localStorage.rail = slim ? "1" : "0";
    document.title = areaName[area] + " · EDY Suite";
  }, [light, slim, area]);
  const notify = useCallback((s: string) => {
    show(s);
    tock((n) => n + 1);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => show(""), 3200);
  }, []);
  if (checking)
    return (
      <main className="login">
        <p role="status">Verificando acesso…</p>
      </main>
    );
  if (!session)
    return (
      <main className="login">
        <section>
          <Brand />
          <h1>Acesso à plataforma</h1>
          <p>Use a chave individual fornecida pelo administrador.</p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void login(
                String(new FormData(e.currentTarget).get("key")).trim(),
              );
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
            <button className="primary">Entrar</button>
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
    ask(false);
  };
  const props: Props = {
    api,
    actor,
    demo,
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
            ["Operação", areas.slice(0, 2)],
            ["Aplicações", areas.slice(2)],
          ].map(([title, items]) => (
            <React.Fragment key={String(title)}>
              <small>{String(title)}</small>
              {(items as Area[])
                .filter((v) => allowed(actor.role, v))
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
          <div className="service">
            <i />
            <div>
              {demo ? "Demonstração local" : "Ambiente autenticado"}
              <small>EDY Suite · 0.1</small>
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
            <button aria-label="Sair" onClick={() => location.reload()}>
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
            Ecossistema
            <b>{areaName[area]}</b>
          </div>
          <button
            aria-label="Assistente"
            aria-keyshortcuts="Control+k"
            className="askBtn"
            onClick={() => ask(true)}
          >
            <ScanSearch />
            <span>Assistente</span>
            <kbd aria-hidden="true"></kbd>
          </button>
          <button
            className="icon"
            aria-label="Atualizar dados"
            title="Atualizar dados"
            onClick={() => notify("Atualizando dados")}
          >
            <RefreshCw />
          </button>
          <button
            className="icon"
            aria-label="Alternar tema"
            title={light ? "Usar tema escuro" : "Usar tema claro"}
            onClick={() => theme(!light)}
          >
            {light ? <Moon /> : <Sun />}
          </button>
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
                  : areaName[actor.role]}
            </small>
          </div>
        </header>
        <main>
          {allowed(actor.role, area) ? (
            <Suspense fallback={<p>Abrindo área…</p>}>
              <Screen {...props} key={location.hash} />
            </Suspense>
          ) : (
            <h1>Área restrita</h1>
          )}
        </main>
        {assistant && <Assistant {...props} close={() => ask(false)} />}
        {msg && (
          <div role="status" className="toast">
            {msg}
          </div>
        )}
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
