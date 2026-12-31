import { useEffect, useState, useRef } from "react";
import { Download, RefreshCw } from "lucide-react";
import { type Props, date, err, money, orderNo } from "../shared";
import { type Board, type Packet, sc } from "../server/exchange";
import "./exchange.css";
const stateNames = {
  manager: "Aguardando gestão",
  finance: "Aguardando financeiro",
  approved: "Aprovada",
  rejected: "Recusada",
  queued: "Pronta para envio",
  offline: "Destino indisponível",
  unknown: "Sem confirmação",
  confirmed: "Confirmada",
};
export function downloadJson(filename: string, data: unknown) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  link.href = url;
  link.download = filename + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const exportEvent = (packet: Packet) =>
  downloadJson(packet.company + "-" + packet.branch + "-" + packet.key, packet);
const tabs = ["Compras", "Mensagens EAI", "Histórico"];
export default function Exchange({ api, actor, navigate, tick }: Props) {
  const [board, setBoard] = useState<Board>(),
    [page, setPage] = useState(0),
    [queue, setQueue] = useState("all"),
    [tab, setTab] = useState(actor.role === "lab" ? 1 : 0),
    [reload, refresh] = useState(0),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [reason, explain] = useState(""),
    [reject, select] = useState(0);
  const [notice, announce] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  const draft = useRef<Record<string, string>>({});
  const admin = actor.role === "admin",
    dispatch = admin || actor.role === "lab";
  const queueQuery = tab === 1 && queue !== "all" ? "&queue=" + queue : "";
  useEffect(() => {
    let live = true;
    setBoard(undefined);
    void api<Board>("/exchange/board?page=" + page + queueQuery).then(
      (b) => {
        if (live) {
          setBoard(b);
          fail("");
        }
      },
      (e) => {
        if (live) fail(err(e));
      },
    );
    return () => {
      live = false;
    };
  }, [api, page, queueQuery, reload, tick]);
  function move(i: number) {
    announce("");
    setTab(i);
    setPage(0);
    select(0);
    explain("");
  }
  async function send(route: string, data: unknown) {
    if (busy) return;
    setBusy(true);
    announce("");
    fail("");
    try {
      const fingerprint = JSON.stringify([route, data]);
      if (pending.current?.fingerprint !== fingerprint)
        pending.current = { fingerprint, key: crypto.randomUUID() };
      const result = await api<{ state?: keyof typeof stateNames }>(
        "/exchange/" + route,
        data,
        pending.current.key,
      );
      pending.current = null;
      announce(
        result.state
          ? stateNames[result.state]
          : route === "submit"
            ? "Mensagem registrada"
            : "Compra enviada para gestão",
      );
      if (route === "request") {
        draft.current = {};
        setPage(0);
      }
      select(0);
      explain("");
      refresh((n) => n + 1);
    } catch (e) {
      fail(err(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>Flow e EAI</h1>
          <p>
            Da autorização de compra à confirmação do ERP · Integração simulada
          </p>
        </div>
        <button className="btn" onClick={() => refresh((n) => n + 1)}>
          <RefreshCw />
          Atualizar
        </button>
      </div>
      <div className="panel fx">
        <div className="filters">
          {tabs.map(
            (t, i) =>
              (admin || i === (dispatch ? 1 : 0)) && (
                <button
                  key={t}
                  aria-pressed={tab === i}
                  onClick={() => move(i)}
                >
                  {t}
                </button>
              ),
          )}
        </div>
        <div className="fxFeedback" role="status">
          {notice}
        </div>
        {tab === 1 && dispatch && (
          <label className="fxQueue">
            Exibir na fila
            <select
              value={queue}
              onChange={(e) => {
                setPage(0);
                setQueue(e.target.value);
                announce("");
              }}
            >
              <option value="all">Todas as mensagens</option>
              <option value="pending">Sem entrega confirmada</option>
              <option value="recovery">Para recuperar</option>
            </select>
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        {!board && !error && <p role="status">Consultando documentos…</p>}
        {board && tab === 0 && (
          <div className="fxCols">
            {(admin || actor.role === "sales") && (
              <form
                className="stack"
                onInput={(e) => {
                  const target = e.target as HTMLInputElement;
                  draft.current[target.name] = target.value;
                }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  void send("request", {
                    supplier: form.get("supplier"),
                    center: form.get("center"),
                    company: form.get("company"),
                    branch: form.get("branch"),
                    cents: Math.round(Number(form.get("price")) * 100),
                  });
                }}
              >
                <h2>Solicitar compra</h2>
                <label>
                  Fornecedor
                  <input
                    required
                    name="supplier"
                    minLength={3}
                    maxLength={90}
                    defaultValue={
                      draft.current.supplier ??
                      (board.demo ? "Oficina Industrial Sul" : "")
                    }
                  />
                </label>
                <div className="fxPair">
                  {[
                    ["Empresa", "company", "01"],
                    ["Filial", "branch", "01"],
                  ].map(([title, name, value]) => (
                    <label key={name}>
                      {title}
                      <input
                        required
                        name={name}
                        pattern="[A-Z0-9]{1,8}"
                        defaultValue={draft.current[name] ?? value}
                      />
                    </label>
                  ))}
                </div>
                <label>
                  Centro de custo
                  <input
                    required
                    name="center"
                    pattern="[A-Z0-9]{1,8}"
                    defaultValue={draft.current.center ?? "PCP"}
                  />
                </label>
                <label>
                  Valor em reais
                  <input
                    name="price"
                    type="number"
                    required
                    min="0.01"
                    max="9999999.99"
                    step="0.01"
                    defaultValue={
                      draft.current.price ?? (board.demo ? 7200 : undefined)
                    }
                  />
                </label>
                <p>
                  Acima de R$ 5.000, a compra passa também pelo financeiro. Cada
                  área tem 24 horas para decidir.
                </p>
                <button className="primary" disabled={busy}>
                  Solicitar aprovação
                </button>
              </form>
            )}
            <section>
              <h2>Solicitações</h2>
              {board.demo && (
                <p>Na simulação, você pode assumir os dois papéis.</p>
              )}
              {!board.requests.length && <p>Nenhuma compra nesta página.</p>}
              {board.requests.map((r) => {
                const pending = r.state === "manager" || r.state === "finance";
                const can =
                  (admin || actor.role === r.state) &&
                  (board.demo || ![r.manager, r.owner].includes(actor.id));
                const ref = { id: r.id, version: r.version };
                return (
                  <article key={r.id}>
                    <div className="between">
                      <b>
                        {sc(r.id)} · {r.supplier}
                      </b>
                      <strong>{money(r.cents)}</strong>
                    </div>
                    <p>
                      {r.company} / {r.branch} · {r.center} · {r.owner}
                    </p>
                    <span>{stateNames[r.state]}</span>
                    {pending && (
                      <small>
                        {r.due < Date.now() ? "Prazo vencido" : "Decidir até"}{" "}
                        {date(r.due)}
                      </small>
                    )}
                    {pending && can && (
                      <div className="actions">
                        {reject !== r.id ? (
                          <>
                            <button
                              className="primary"
                              disabled={busy}
                              onClick={() => send("approve", ref)}
                            >
                              Aprovar{" "}
                              {r.state === "manager"
                                ? "pela gestão"
                                : "pelo financeiro"}
                            </button>
                            <button
                              className="btn"
                              onClick={() => {
                                select(r.id);
                                explain("");
                              }}
                            >
                              Recusar
                            </button>
                          </>
                        ) : (
                          <>
                            <label>
                              Motivo da recusa
                              <input
                                autoFocus
                                maxLength={160}
                                value={reason}
                                onChange={(e) => explain(e.target.value)}
                              />
                            </label>
                            <button
                              className="btn"
                              disabled={busy || reason.trim().length < 4}
                              onClick={() => send("reject", { ...ref, reason })}
                            >
                              Confirmar recusa
                            </button>
                            <button className="btn" onClick={() => select(0)}>
                              Voltar
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {pending && !can && (
                      <p>Aguardando decisão de outro responsável.</p>
                    )}
                    {dispatch && r.state === "approved" && (
                      <button className="btn" onClick={() => move(1)}>
                        Ver mensagens EAI
                      </button>
                    )}
                  </article>
                );
              })}
            </section>
          </div>
        )}
        {board && tab === 1 && (
          <div className="fxCols">
            {dispatch && (
              <section>
                <h2>Vendas do Protheus Lab</h2>
                <p>Selecione um recibo para gerar a mensagem de venda.</p>
                {board.receipts.map((r) => (
                  <article key={r.id}>
                    <b>
                      {orderNo(r.orderId)} · {money(r.cents)}
                    </b>
                    <small>
                      Empresa {r.company} · Filial {r.branch}
                    </small>
                    <button
                      disabled={busy}
                      className="btn"
                      onClick={() => send("submit", { id: r.id })}
                    >
                      Adicionar à fila
                    </button>
                  </article>
                ))}
                <button className="btn" onClick={() => navigate("lab")}>
                  Abrir Protheus Lab
                </button>
              </section>
            )}
            <section>
              <h2>Fila de integração</h2>
              <p>
                O envio usa o destino simulado. Exporte o JSON para o serviço
                local opcional.
              </p>
              {!board.queue.length && (
                <p role="status">
                  {page
                    ? "Nenhuma mensagem nesta página."
                    : queue === "recovery"
                      ? "Nenhum envio para recuperar."
                      : queue === "pending"
                        ? "Nenhuma entrega pendente."
                        : "Aprove uma compra ou adicione um recibo de venda."}
                </p>
              )}
              {board.queue.map((q) => (
                <article key={q.id}>
                  <div className="between">
                    <b>
                      {q.packet.key} · {money(q.packet.cents)}
                    </b>
                    <span>{stateNames[q.state]}</span>
                  </div>
                  <p>
                    Empresa {q.packet.company} · Filial {q.packet.branch} ·
                    Tentativas {q.attempts}
                  </p>
                  {q.state === "unknown" && (
                    <p>
                      Confira o registro no destino. Recupere o envio com a mesma
                      chave para consultar a confirmação sem duplicar a operação.
                    </p>
                  )}
                  {q.state === "offline" && (
                    <p>Recupere o envio quando o destino voltar a responder.</p>
                  )}
                  {q.receipt && (
                    <small>Registro no destino · {q.receipt}</small>
                  )}
                  {dispatch && (
                    <div className="actions">
                      {q.state !== "confirmed" &&
                        (["normal", "offline", "lost"] as const).map(
                          (mode, i) => (
                            <button
                              key={mode}
                              className={i ? "btn" : "primary"}
                              disabled={busy}
                              onClick={() =>
                                send("deliver", {
                                  id: q.id,
                                  version: q.version,
                                  mode,
                                })
                              }
                            >
                              {
                                [
                                  q.attempts
                                    ? "Recuperar envio"
                                    : "Enviar ao ERP",
                                  "Simular indisponibilidade",
                                  "Perder confirmação",
                                ][i]
                              }
                            </button>
                          ),
                        )}
                      <button
                        className="btn"
                        onClick={() => exportEvent(q.packet)}
                      >
                        <Download />
                        JSON
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </section>
          </div>
        )}
        {board && tab === 2 && (
          <section className="pad">
            <h2>Decisões e tentativas</h2>
            {board.events.length === 0 && <p>Nenhum evento nesta página.</p>}
            {board.events.map((e, i) => (
              <article key={i}>
                <div className="between">
                  <b>
                    {e.subject} · {e.detail}
                  </b>
                  <small>
                    {e.actor} · {date(e.at)}
                  </small>
                </div>
              </article>
            ))}
          </section>
        )}
        {board && (board.more[tab] || page > 0) && (
          <div className="pager pad">
            <button
              className="btn"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              Anterior
            </button>
            <span>Página {page + 1}</span>
            <button
              className="btn"
              disabled={!board.more[tab]}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </button>
          </div>
        )}
      </div>
    </>
  );
}
