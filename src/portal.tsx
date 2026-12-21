import { useEffect, useRef, useState } from "react";
import {
  Truck,
  PackageCheck,
  ClipboardList,
  Check,
  ReceiptText,
  ScanLine,
  Blocks,
  FileCheck2,
  Boxes,
  ScanSearch,
  X,
  Plus,
  Route,
  Search,
} from "lucide-react";
import {
  allowed,
  areas,
  areaName,
  orderNo,
  date,
  err,
  stageName,
  type Order,
  type Area,
  type Props,
} from "../shared.ts";
import type { Service } from "../server/hub.ts";
import { selectedId } from "./reference";
type Task = {
  id: number;
  title: string;
  area: Area;
  version: number;
  done: number | null;
  source: string;
  owner: string;
  created: number;
};
type Summary = {
  stats: Record<string, number>;
  list: Order[];
  order?: Order & { name: string; sku: string };
  tasks: Task[];
  lab?: { id: number };
  transport?: { tracking: string };
  fiscal?: { number: string; status: string };
  records: {
    id: number;
    area: Area;
    actor: string;
    route: string;
    at: number;
  }[];
};
export function Hub({
  actor,
  api,
  tick,
  notify,
  navigate,
  demo,
  canWrite,
}: Props) {
  const [d, set] = useState<Summary>(),
    [id, select] = useState(selectedId),
    [error, fail] = useState(""),
    [links, link] = useState<Service[]>([]),
    [done, filter] = useState(false);
  useEffect(() => {
    let alive = true;
    api<Summary>("/hub/overview?id=" + id + "&done=" + Number(done))
      .then((v) => {
        if (alive) {
          set(v);
          fail("");
        }
      })
      .catch((e) => {
        if (alive) fail(err(e));
      });
    return () => {
      alive = false;
    };
  }, [tick, id, api, done]);
  useEffect(() => {
    let alive = true;
    api<Service[]>("/hub/services")
      .then((v) => {
        if (alive) link(v);
      })
      .catch(() => link([]));
    return () => {
      alive = false;
    };
  }, [tick, api]);
  const can = (v: Area) => allowed(actor.role, v);
  if (!d)
    return error ? (
      <div className="panel pad stack">
        <p role="alert">{error}</p>
        <button
          className="btn"
          onClick={() => {
            history.replaceState(null, "", "#hub");
            select(0);
            fail("");
            notify("Atualizando a Central");
          }}
        >
          Voltar à Central
        </button>
      </div>
    ) : (
      <p role="status">Consultando operação…</p>
    );
  const o = d.order;
  const step = [
    "confirmed",
    "reserved",
    "picked",
    "shipped",
    "delivered",
  ].indexOf(o?.status || "");
  const tasks = d.tasks.filter((t) => !!t.done === done);
  const stages = [
    ["sales", ReceiptText, "Pedido", "Confirmado"],
    ["wms", Boxes, "Reserva", "Estoque"],
    ["wms", ScanLine, "Separação", "Warehouse"],
    ["tms", Truck, "Despacho", "Logística"],
    ["tms", PackageCheck, "Entrega", "Destino"],
  ] as const;
  return (
    <>
      <div className="heading">
        <div>
          <h1>Central de operações</h1>
          <p>
            {new Intl.DateTimeFormat("pt-BR", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(new Date())}{" "}
            · {demo ? "Matriz · São Paulo" : "Operação integrada"}
          </p>
        </div>
        {can("sales") && (
          <button className="primary" onClick={() => navigate("sales")}>
            <ReceiptText />
            Ver pedidos
          </button>
        )}
      </div>
      <section aria-label="Operação atual" className="metrics panel">
        {(
          [
            ["waiting", "A reservar", "wms", ClipboardList],
            ["preparing", "No armazém", "wms", Boxes],
            ["transit", "Em trânsito", "tms", Truck],
            ["delivered", "Entregues", "tms", PackageCheck],
          ] as const
        ).map(([k, title, v, I]) => (
          <button disabled={!can(v)} key={k} onClick={() => navigate(v)}>
            <span>
              <I />
              {title}
            </span>
            <strong>{d.stats[k].toLocaleString("pt-BR")}</strong>
          </button>
        ))}
      </section>
      {o && (
        <section className="panel tracker">
          <div className="between">
            <h2 className="actions">
              <Route />
              Percurso do pedido
            </h2>
            <select
              aria-label="Pedido acompanhado"
              value={o.id}
              onChange={(e) => {
                const pv = Number(e.target.value);
                history.replaceState(null, "", "#hub?pv=" + pv);
                select(pv);
              }}
            >
              {d.list.map((n) => (
                <option key={n.id} value={n.id}>
                  {orderNo(n.id)} · {n.customer}
                </option>
              ))}
            </select>
          </div>
          <div className="between summaryLine">
            <div>
              <b>{o.customer}</b> · {o.city}
              <small>
                {o.qty.toLocaleString("pt-BR")} × {o.name} · {o.sku}
              </small>
            </div>
            <span className={"tag phase-" + o.status}>
              {stageName[o.status]}
            </span>
          </div>
          <div className="track">
            {stages.map(([area, I, title, sub], i) => (
              <button
                key={i}
                disabled={
                  !can(area) ||
                  (area === "wms" && (step > 2 || step < 0)) ||
                  (area === "tms" && step < 2)
                }
                className={i < step ? "past" : i === step ? "now" : ""}
                onClick={() => navigate(area, o.id)}
              >
                <i>{i < step ? <Check /> : <I />}</i>
                <span>
                  {title}
                  <small>
                    {i < step
                      ? "Concluído"
                      : i === step
                        ? step === 4
                          ? "Concluído"
                          : "Etapa atual"
                        : step < 0
                          ? "Cancelado"
                          : sub}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <div className="trace">
            {can("lab") && (
              <button onClick={() => navigate("lab", o.id)}>
                <Blocks />
                {d.lab ? "Ver simulação no Lab" : "Simular no Lab"}
              </button>
            )}
            {can("fiscal") && (
              <button onClick={() => navigate("fiscal", o.id)}>
                <FileCheck2 />
                {d.fiscal
                  ? "Ver NF-e " + d.fiscal.number
                  : "Conferir nota fiscal"}
              </button>
            )}
            {d.transport && (
              <button onClick={() => navigate("tms", o.id)}>
                <Truck />
                Rastreio · {d.transport.tracking}
              </button>
            )}
            <small>Atualizado em {date(o.updatedAt)}</small>
          </div>
        </section>
      )}
      <div className="workspaceGrid">
        <section className="panel">
          <div className="pad between">
            <h2>Fila de tarefas</h2>
            <button className="link" onClick={() => filter(!done)}>
              {done ? "Ver pendentes" : "Ver concluídas"}
            </button>
          </div>
          {tasks.length === 100 && (
            <p className="pad">Exibindo as 100 tarefas mais recentes.</p>
          )}
          {!tasks.length && (
            <p className="empty">
              Nenhuma tarefa {done ? "concluída" : "pendente"}.
            </p>
          )}
          {tasks.map((t) => (
            <div key={t.id} className="taskLine">
              <button
                className="taskTitle"
                onClick={() =>
                  navigate(
                    t.area,
                    Number(t.title.match(/\bPV-(\d+)\b/i)?.[1]) || undefined,
                  )
                }
              >
                {t.title}
                <small>
                  {areaName[t.area]} · {t.source ? "Automática" : t.owner} ·{" "}
                  {date(t.created)}
                </small>
              </button>
              {!done && canWrite && (
                <button
                  className="icon"
                  title="Concluir"
                  aria-label={"Concluir " + t.title}
                  onClick={async () => {
                    try {
                      await api("/hub/finish", {
                        id: t.id,
                        version: t.version,
                      });
                      notify("Tarefa concluída");
                    } catch (e) {
                      fail(err(e));
                    }
                  }}
                >
                  <Check />
                </button>
              )}
            </div>
          ))}
          {error && (
            <p role="alert" className="pad">
              {error}
            </p>
          )}
        </section>
        <section className="panel">
          <h2 className="pad">Integrações</h2>
          {links.map((l) => (
            <div key={l.name} className="taskLine">
              <div>
                <b>{l.name}</b>
                {l.ok && <span className="online">Online</span>}
                <small>{l.info}</small>
              </div>
              {l.ok ? (
                <a
                  aria-label={"Abrir " + l.name + " em outra aba"}
                  className="tag"
                  href={"http://127.0.0.1:" + l.port}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir
                </a>
              ) : (
                <small>Offline</small>
              )}
            </div>
          ))}
          {(
            [
              ["CRM", "sales", "Empresas · CSV", "crm"],
              ["Enterprise", "bi", "Vendas · CSV", "enterprise"],
              ["Help Desk", "bi", "Chamados · JSON", "helpdesk"],
            ] as const
          ).map(
            ([name, v, label, source]) =>
              can(v) && (
                <button
                  key={name}
                  className="taskLine"
                  onClick={() => {
                    if (canWrite) location.hash = v + "?import=" + source;
                    else navigate(v);
                  }}
                >
                  <span>
                    <b>{name}</b>
                    <small>{label}</small>
                  </span>
                  <span className="link">
                    {canWrite
                      ? "Importar"
                      : v === "sales"
                        ? "Ver pedidos"
                        : "Ver indicadores"}
                  </span>
                </button>
              ),
          )}
          {!links.length && !can("sales") && !can("bi") && (
            <p className="pad">Conectores disponíveis para a administração.</p>
          )}
        </section>
      </div>
      {d.records.length > 0 && (
        <details className="panel pad">
          <summary>Atividade recente</summary>
          {d.records.map((r) => (
            <p key={r.id}>
              {date(r.at)} · {areaName[r.area]} / {r.route} · {r.actor}
            </p>
          ))}
        </details>
      )}
    </>
  );
}
type Answer = {
  pv: number;
  area: Area;
  mode: string;
  facts: string[];
  source: string;
  draft: string;
};
export function Assistant({
  close,
  api,
  actor,
  canWrite,
  navigate,
  notify,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, change] = useState(""),
    [result, set] = useState<Answer>(),
    [busy, wait] = useState(false),
    [title, edit] = useState<string | null>(null),
    [error, fail] = useState(""),
    [area, target] = useState<Area>("sales");
  const key = useRef(crypto.randomUUID());
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function search(q: string) {
    change(q);
    set(undefined);
    wait(true);
    fail("");
    edit(null);
    try {
      const a = await api<Answer>("/hub/ask", { text: q });
      set(a);
      target(a.area);
      key.current = crypto.randomUUID();
    } catch (e) {
      fail(err(e));
    } finally {
      wait(false);
    }
  }
  return (
    <dialog
      className="assistant"
      ref={dialog}
      onClose={close}
      aria-label="Assistente de operações"
    >
      <header>
        <h2 className="actions">
          <ScanSearch />
          Assistente de operações
        </h2>
        <button aria-label="Fechar" onClick={close}>
          <X />
        </button>
      </header>
      <div className="inner">
        <form
          className="query"
          onSubmit={(e) => {
            e.preventDefault();
            void search(text);
          }}
        >
          <input
            required
            minLength={2}
            maxLength={240}
            aria-label="Consulta"
            placeholder="Onde está o PV-00001?"
            value={text}
            onChange={(e) => {
              change(e.target.value);
              set(undefined);
              edit(null);
            }}
            disabled={busy}
          />
          <button className="primary" disabled={busy} aria-label="Consultar">
            <Search />
          </button>
        </form>
        {!busy && !result && (
          <div className="stack">
            <small>Consultas sugeridas</small>
            {[
              "Onde está o PV-00001?",
              ...(allowed(actor.role, "wms")
                ? ["Quais produtos têm saldo em estoque?"]
                : []),
              ...(allowed(actor.role, "fiscal")
                ? ["Quais notas precisam de conferência?"]
                : []),
              ...(allowed(actor.role, "tms")
                ? [
                    "Como estão as entregas?",
                    "O que está em rota para Fortaleza?",
                  ]
                : []),
              ...(allowed(actor.role, "batches")
                ? ["Quais grupos têm entrega parcial?"]
                : []),
              ...(allowed(actor.role, "ops")
                ? ["Como está a fila de envios?"]
                : []),
            ].map((q) => (
              <button key={q} className="between btn" onClick={() => search(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        {busy && <p role="status">Consultando a operação local…</p>}
        {result && (
          <>
            <div className="between">
              <h3>{result.source}</h3>
              <small>{result.mode}</small>
            </div>
            <div>
              {result.facts.length ? (
                result.facts.map((f, i) => (
                  <div key={i} className="fact">
                    {f}
                  </div>
                ))
              ) : (
                <p>Não encontrei registros para essa consulta.</p>
              )}
            </div>
            <div className="actions">
              <button
                className="btn"
                onClick={() => navigate(result.area, result.pv)}
              >
                Abrir {areaName[result.area]}
              </button>
              {canWrite && title === null && (
                <button className="link" onClick={() => edit(result.draft)}>
                  <Plus />
                  Preparar tarefa
                </button>
              )}
            </div>
            {title !== null && (
              <form
                className="stack"
                onSubmit={async (e) => {
                  e.preventDefault();
                  wait(true);
                  try {
                    await api("/hub/task", { title, area }, key.current);
                    notify("Tarefa criada na Central");
                    close();
                  } catch (e) {
                    fail(err(e));
                  } finally {
                    wait(false);
                  }
                }}
              >
                <label>
                  Tarefa
                  <input
                    required
                    minLength={4}
                    maxLength={150}
                    value={title}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
                <label>
                  Destino
                  <select
                    value={area}
                    onChange={(e) => target(e.target.value as Area)}
                  >
                    {areas
                      .filter(
                        (v) =>
                          allowed(actor.role, v) &&
                          (v !== "hub" || actor.role === "admin"),
                      )
                      .map((a) => (
                        <option key={a} value={a}>
                          {areaName[a]}
                        </option>
                      ))}
                  </select>
                </label>
                <button className="primary" disabled={busy}>
                  Confirmar tarefa
                </button>
              </form>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
