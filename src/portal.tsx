import { useEffect, useRef, useState } from "react";
import {
  Network,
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
  scenario?: { id: number; next: string | null };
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
    [links, link] = useState<Service[] | "loading" | "error">("loading"),
    [attempt, retry] = useState(0),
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
    link("loading");
    api<Service[]>("/hub/services")
      .then((v) => {
        if (alive) link(v);
      })
      .catch(() => {
        if (alive) link("error");
      });
    return () => {
      alive = false;
    };
  }, [tick, api, attempt]);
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
        <div className="actions">
          {can("scenario") && (
            <button className="btn" onClick={() => navigate("scenario")}>
              <Network /> Conhecer o ecossistema
            </button>
          )}
          {can("sales") && (
            <button className="primary" onClick={() => navigate("sales")}>
              <ReceiptText />
              Ver pedidos
            </button>
          )}
        </div>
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
            {d.scenario && (
              <button
                onClick={() => {
                  location.hash = "scenario?run=" + d.scenario!.id;
                }}
              >
                <Network />
                {d.scenario.next ? "Continuar percurso" : "Ver percurso"}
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
          {links === "loading" ? (
            <p className="pad" role="status">
              Consultando serviços locais…
            </p>
          ) : links === "error" ? (
            <div className="pad stack">
              <p role="alert">Não foi possível consultar os serviços locais.</p>
              <button className="btn" onClick={() => retry((n) => n + 1)}>
                Tentar novamente
              </button>
            </div>
          ) : links.length === 0 ? (
            <p className="pad" role="status">
              {can("sales") || can("bi")
                ? "Nenhum serviço local disponível neste ambiente."
                : "Conectores disponíveis para a administração."}
            </p>
          ) : (
            links.map((l) => (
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
            ))
          )}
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
import { GuidanceBody, History, type Guidance, type Queue } from "./copilot";
type Answer = {
  runId?: number;
  pv: number;
  area: Area;
  mode: string;
  facts: string[];
  source: string;
  draft: string;
};
export function Assistant({
  queue,
  initial,
  simulation,
  close,
  api,
  actor,
  canWrite,
  navigate,
  notify,
}: Props & { queue: Queue; initial: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [guide, describe] = useState<Guidance>();
  const [history, showHistory] = useState(!initial && queue.count > 0);
  function open(link: Guidance["links"][number]) {
    if (link.days) {
      wait(true);
      fail("");
      void import("./bi")
        .then(async ({ exportCsv }) =>
          exportCsv(
            await api<Parameters<typeof exportCsv>[0]>(
              "/bi/summary?days=" + link.days,
            ),
          ),
        )
        .catch((e) => fail(err(e)))
        .finally(() => wait(false));
      return;
    }
    if (link.source) {
      const path = "#" + link.area + "?import=" + link.source;
      if (location.hash === path)
        window.history.replaceState(null, "", "#" + link.area);
      location.hash = path;
      close();
      return;
    }
    if (link.run) {
      location.hash = "scenario?run=" + link.run;
      close();
    } else navigate(link.area, link.id);
  }
  async function command(id: string, stop = false) {
    wait(true);
    fail("");
    try {
      await queue.command(id, stop);
      describe(undefined);
      change("");
      showHistory(true);
    } catch (e) {
      fail(err(e));
    } finally {
      wait(false);
    }
  }
  const [text, change] = useState(""),
    [result, set] = useState<Answer>(),
    [busy, wait] = useState(false),
    [title, edit] = useState<string | null>(null),
    [error, fail] = useState(""),
    [area, target] = useState<Area>("sales");
  const key = useRef(crypto.randomUUID());
  useEffect(() => {
    dialog.current?.showModal();
    if (initial) void search(initial);
  }, []);
  async function search(q: string) {
    change(q);
    describe(undefined);
    showHistory(false);
    set(undefined);
    wait(true);
    fail("");
    edit(null);
    try {
      const a = await api<Answer | Guidance>("/hub/prepare", {
        text: q,
        context: selectedId() || undefined,
      });
      if ("answer" in a) {
        if (a.show && a.links[0]) {
          open(a.links[0]);
          return;
        }
        describe(a);
        return;
      }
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
        <div className="workerTabs">
          <button aria-pressed={!history} onClick={() => showHistory(false)}>
            Consulta e ações
          </button>
          <button aria-pressed={history} onClick={() => showHistory(true)}>
            Execuções{queue.count ? " · " + queue.count : ""}
          </button>
        </div>
        {history ? (
          <History
            queue={queue}
            open={open}
            busy={busy}
            stop={(id) => void command(id, true)}
          />
        ) : (
          <>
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
                  describe(undefined);
                  fail("");
                  set(undefined);
                  edit(null);
                }}
                disabled={busy}
              />
              <button
                className="primary"
                disabled={busy}
                aria-label="Consultar"
              >
                <Search />
              </button>
            </form>
            {!busy && !result && !guide && (
              <div className="examples">
                <p className="workerHelp">
                  {selectedId()
                    ? "Pedido selecionado · " + orderNo(selectedId()) + ". "
                    : ""}
                  {canWrite
                    ? "Consulte um registro ou peça uma ação. Confira os dados e confirme antes de executar."
                    : "Consulte os registros disponíveis para o seu perfil."}
                </p>
                {[
                  "O que você pode fazer?",
                  "Como funcionam as tarefas?",
                  ...(["lab", "admin"].includes(actor.role) ? ["Diagnóstico da fila EAI"] : []),
                  ...(actor.role === "admin"
                    ? [
                        "Relatório de riscos",
                        "Abrir tarefas do relatório de riscos",
                      ]
                    : []),
                  "Onde está o PV-00001?",
                  ...(allowed(actor.role, "bi")
                    ? ["Exportar relatório de 7 dias"]
                    : []),
                  "Minhas tarefas",
                  ...(canWrite && allowed(actor.role, "fiscal")
                    ? ["Criar tarefa em Fiscal: conferir fatura"]
                    : []),
                  ...(canWrite && allowed(actor.role, "wms") && selectedId()
                    ? ["Reservar " + orderNo(selectedId())]
                    : []),
                  ...(simulation && actor.role === "admin"
                    ? [
                        "Executar venda completa em segundo plano",
                        "Como está o último percurso?",
                      ]
                    : []),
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
                  <button key={q} className="between" onClick={() => search(q)}>
                    {q}
                  </button>
                ))}
              </div>
            )}
            {busy && <p role="status">Consultando a operação local…</p>}
            {guide && (
              <>
                {guide.answer !== guide.proposal?.label && (
                  <GuidanceBody guide={guide} />
                )}
                {guide.proposal && (
                  <div className="workerConfirm">
                    <h3>{guide.proposal.label}</h3>
                    <small>
                      Após confirmar, você pode fechar o assistente. Acompanhe o
                      resultado em Execuções.
                    </small>
                    <div className="actions">
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => void command(guide.proposal!.id)}
                      >
                        Confirmar e executar
                      </button>
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() => {
                          describe(undefined);
                          change("");
                          fail("");
                        }}
                      >
                        Descartar
                      </button>
                    </div>
                  </div>
                )}
                {guide.links.length > 0 && (
                  <div className="actions">
                    {guide.links.map((l, i) => (
                      <button className="link" key={i} onClick={() => open(l)}>
                        {l.label}
                      </button>
                    ))}
                  </div>
                )}
                {!!guide.choices?.length && (
                  <div className="examples">
                    {guide.choices.map((q) => (
                      <button key={q} onClick={() => void search(q)}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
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
                    onClick={() => {
                      if (result.runId) {
                        location.hash = "scenario?run=" + result.runId;
                        close();
                      } else navigate(result.area, result.pv);
                    }}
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
                              v !== "cases" &&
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
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
