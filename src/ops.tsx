import { useEffect, useState } from "react";
import {
  Activity,
  Archive,
  CheckCircle2,
  ClipboardList,
  Download,
  RefreshCw,
  Truck,
} from "lucide-react";
import {
  areas,
  areaName,
  orderNo,
  err,
  date,
  type Area,
  type Props,
} from "../shared";
import { ControlCenter } from "./control";
import "./ops.css";
type Entry = {
  id: number;
  actor: string;
  area: Area;
  route: string;
  ref: string;
  at: number;
};
type Pending = {
  orderId: number;
  job: string | null;
  at: number;
  lastAt: number | null;
  acceptedAt: number | null;
  attempts: number | null;
  version: number;
};
type Event = {
  id: number;
  actor: string;
  status: number;
  kind: string;
  at: number;
};
type View = {
  at: number;
  tenant: string;
  stats: Record<string, number>;
  audit: Entry[];
  more: boolean;
  outbox: Pending[];
  events: Event[];
  journeys: {
    id: number;
    orderId: number | null;
    ref: string;
    next: string | null;
    title: string;
    failed: number;
    at: number;
  }[];
};
const verbs: Record<string, string> = {
  start: "Início do percurso",
  advance: "Etapa do percurso",
  create: "Cadastro",
  cancel: "Cancelamento",
  send: "Solicitação de envio",
  map: "Mapeamento",
  simulate: "Simulação",
  import: "Importação",
  review: "Conferência",
  reserve: "Reserva",
  release: "Liberação",
  pick: "Separação",
  receive: "Entrada",
  ship: "Despacho",
  event: "Ocorrência ou andamento",
  deliver: "Entrega",
  task: "Nova tarefa",
  finish: "Tarefa concluída",
  return: "Devolução",
};
export default function Monitor({
  api,
  notify,
  tick,
  demo,
  simulation,
}: Props) {
  const [view, show] = useState<View>(),
    [error, fail] = useState(""),
    [tab, select] = useState("Atividade"),
    [area, filter] = useState(""),
    [cursor, page] = useState<number[]>([]),
    [reload, refresh] = useState(0),
    [sending, send] = useState(0);
  useEffect(() => {
    let live = true;
    const params = new URLSearchParams();
    if (area) params.set("area", area);
    if (cursor.length) params.set("before", String(cursor.at(-1)));
    async function load() {
      try {
        const v = await api<View>("/ops/overview?" + params);
        if (live) {
          show(v);
          fail("");
        }
      } catch (e) {
        if (live) fail(err(e));
      }
    }
    void load();
    return () => {
      live = false;
    };
  }, [area, cursor, reload, tick, api]);
  function exportLog() {
    if (!view) return;
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { tenant: view.tenant, at: view.at, records: view.audit },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "EDY-atividade-" + view.at + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function retry(row: Pending) {
    if (
      sending ||
      !confirm(
        "Reenviar " +
          orderNo(row.orderId) +
          " ao Connect local com a mesma chave?",
      )
    )
      return;
    send(row.orderId);
    try {
      const result = await api<{ job: string }>("/sales/send", {
        id: row.orderId,
        version: row.version,
      });
      notify("Aceite registrado · " + result.job);
    } catch (e) {
      fail(err(e));
    } finally {
      send(0);
    }
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>Monitoramento</h1>
          <p>
            {simulation
              ? "Simulação de funcionamento"
              : "Empresa " + (view?.tenant || "…")}{" "}
            · {view ? "Atualizado em " + date(view.at) : "Atualizando"}
          </p>
        </div>
        <button className="btn" onClick={() => refresh((n) => n + 1)}>
          <RefreshCw />
          Atualizar painel
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {view && (
        <>
          <div className="panel metrics">
            {(
              [
                ["writes", "Operações", "Últimas 24 horas", Activity],
                ["pending", "Envios pendentes", "Aguardam o Connect", Archive],
                [
                  "delayed",
                  "Entregas em atraso",
                  "Aguardam comprovante",
                  Truck,
                ],
                ["tasks", "Tarefas abertas", "Todas as áreas", ClipboardList],
              ] as const
            ).map(([key, title, sub, I]) => (
              <div key={key}>
                <span>
                  <I />
                  {title}
                </span>
                <strong>{view.stats[key]}</strong>
                <small>{sub}</small>
              </div>
            ))}
          </div>
          <div className="panel pad between ops-balance">
            <div>
              <h2>
                <CheckCircle2 />
                Conciliação de estoque
              </h2>
              <p>
                {view.stats.mismatches
                  ? view.stats.mismatches +
                    " produtos com divergência entre reserva e pedido."
                  : "As reservas conferem com as parcelas em aberto."}
              </p>
            </div>
            <small>
              {view.stats.accepted} envios aceitos · {view.stats.errors} falhas
              registradas em 24 h
            </small>
          </div>
          <section className="panel ops-panel">
            <div className="filters">
              {[
                "Atividade",
                "Control Center",
                "Segurança",
                "Fila de envio",
                ...(simulation ? ["Percursos"] : []),
                "Eventos de acesso",
              ].map((name) => (
                <button
                  key={name}
                  aria-pressed={tab === name}
                  onClick={() => select(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            {tab === "Control Center" || tab === "Segurança" ? (
              <ControlCenter
                api={api}
                security={tab === "Segurança"}
                tick={tick + reload}
              />
            ) : tab === "Atividade" ? (
              <>
                <div className="filters">
                  <select
                    aria-label="Filtrar atividade por área"
                    value={area}
                    onChange={(e) => {
                      filter(e.target.value);
                      page([]);
                    }}
                  >
                    <option value="">Todas as áreas</option>
                    {areas
                      .filter((v) => v !== "ops")
                      .map((v) => (
                        <option key={v} value={v}>
                          {areaName[v]}
                        </option>
                      ))}
                  </select>
                  <button
                    className="btn"
                    disabled={!view.audit.length}
                    onClick={exportLog}
                  >
                    <Download />
                    Exportar página
                  </button>
                </div>
                {view.audit.length ? (
                  view.audit.map((r) => (
                    <div className="ops-line" key={r.id}>
                      <span>
                        <b>{verbs[r.route] || r.route}</b>
                        <small>
                          {areaName[r.area]} {r.ref ? "· " + r.ref : ""}
                        </small>
                      </span>
                      <span>{r.actor}</span>
                      <small>{date(r.at)}</small>
                    </div>
                  ))
                ) : (
                  <p className="empty">
                    Nenhuma operação registrada nesta seleção.
                  </p>
                )}
                <div className="pad between">
                  <button
                    className="btn"
                    disabled={!cursor.length}
                    onClick={() => page(cursor.slice(0, -1))}
                  >
                    Anterior
                  </button>
                  <small>Página {cursor.length + 1}</small>
                  <button
                    className="btn"
                    disabled={!view.more}
                    onClick={() => page([...cursor, view.audit.at(-1)!.id])}
                  >
                    Próxima
                  </button>
                </div>
              </>
            ) : tab === "Percursos" ? (
              <>
                <p className="pad">
                  Até 30 percursos, com as recusas pendentes primeiro. Selecione
                  um pedido para continuar do ponto em que parou.
                </p>
                {view.journeys.length ? (
                  view.journeys.map((r) => (
                    <div key={r.id} className="ops-line">
                      <span>
                        <b>
                          {r.orderId ? orderNo(r.orderId) : "Proposta " + r.id}
                        </b>
                        <small>
                          {r.title} · {r.ref}
                        </small>
                      </span>
                      <span>
                        {r.failed
                          ? "Requer correção"
                          : r.next
                            ? "Em andamento"
                            : "Concluído"}
                        <small>{date(r.at)}</small>
                      </span>
                      <button
                        className="btn"
                        onClick={() => {
                          location.hash = "scenario?run=" + r.id;
                        }}
                      >
                        {r.next ? "Continuar" : "Ver resultado"}
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="empty">Nenhum percurso iniciado.</p>
                )}
              </>
            ) : tab === "Fila de envio" ? (
              <>
                <p className="pad">
                  Até 50 envios, com os pendentes primeiro. O aceite do Connect
                  confirma a entrada na fila. Confira a execução de destino no
                  Connect.
                </p>
                {view.outbox.length ? (
                  view.outbox.map((r) => (
                    <div key={r.orderId} className="ops-line">
                      <span>
                        <b>{orderNo(r.orderId)}</b>
                        <small>
                          {date(r.at)} · {r.attempts ?? 0} tentativas
                        </small>
                      </span>
                      <span>{r.job ? "Aceito" : "Pendente"}</span>
                      {r.job ? (
                        <small>{r.job}</small>
                      ) : demo ? (
                        <button
                          className="btn"
                          onClick={() => retry(r)}
                          disabled={!!sending}
                        >
                          Reenviar
                        </button>
                      ) : (
                        <small>Envio desativado</small>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="empty">Nenhum envio registrado.</p>
                )}
              </>
            ) : (
              <>
                <p className="pad">
                  Últimos 20 eventos de autenticação e falhas de requisição
                  registrados.
                </p>
                {view.events.length ? (
                  view.events.map((e) => (
                    <div key={e.id} className="ops-line">
                      <span>
                        <b>
                          {(
                            {
                              login: "Entrada",
                              logout: "Saída",
                              start: "Início do SSO",
                              callback: "Retorno do SSO",
                            } as Record<string, string>
                          )[e.kind] ||
                            areaName[e.kind as Area] ||
                            "Acesso"}
                        </b>
                        <small>
                          {e.actor === "anonymous"
                            ? "Sessão de acesso"
                            : e.actor}
                        </small>
                      </span>
                      <span className={e.status >= 400 ? "danger" : ""}>
                        HTTP {e.status}
                      </span>
                      <small>{date(e.at)}</small>
                    </div>
                  ))
                ) : (
                  <p className="empty">Nenhum evento de acesso registrado.</p>
                )}
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}
