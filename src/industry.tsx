import { useEffect, useRef, useState, type FormEvent } from "react";
import { Factory, PackagePlus, Plus, Wrench, X } from "lucide-react";
import { type Props, date, err } from "../shared.ts";
import type { Board, Operation } from "../server/industry.ts";
import { routeParams } from "./reference";
import "./industry.css";

const stage = {
  planned: "Planejada",
  reserved: "Materiais reservados",
  running: "Em montagem",
  stopped: "Parada",
  quality: "Em inspeção",
  approved: "Aguardando entrada",
  released: "Liberada",
  cancelled: "Cancelada",
  rejected: "Rejeitada",
};
const actions = {
  plan: "Criar ordem",
  reserve: "Reservar materiais",
  start: "Iniciar montagem",
  stop: "Registrar parada",
  repair: "Retomar montagem",
  finish: "Enviar para inspeção",
  inspect: "Registrar inspeção",
  release: "Liberar para o estoque",
  cancel: "Cancelar ordem",
  receive: "Receber material",
  service: "Registrar preventiva",
};
type Action = keyof typeof actions;
type Prompt =
  | {
      action: "stop" | "repair" | "inspect" | "release" | "cancel";
      op: Operation;
    }
  | { action: "service"; station: Board["centers"][number] }
  | { action: "receive"; material: string; qty: number };
type Needs = Board["requirements"];
const code = (id: number) => "OP-" + String(id).padStart(5, "0");
const lot = (id: number) => "LT-" + String(id).padStart(5, "0");
const minutes = (n: number) =>
  n >= 60
    ? Math.floor(n / 60) + " h " + (n % 60 ? (n % 60) + " min" : "")
    : n + " min";
function Materials({
  items,
  receive,
}: {
  items: Needs;
  receive?: (p: Prompt) => void;
}) {
  return (
    <section className="ind-materials">
      <h3>Necessidade de materiais</h3>
      {items.map((n) => (
        <div className="ind-part" key={n.material}>
          <div>
            <strong>{n.name}</strong>
            <small>
              {n.unit} por produto · {n.available} disponíveis
            </small>
          </div>
          <div>
            <strong>{n.required} un.</strong>
            {n.missing > 0 ? (
              <small className="changes">Faltam {n.missing}</small>
            ) : (
              <small>Disponível</small>
            )}
          </div>
          {receive && n.missing > 0 && (
            <button
              className="btn"
              type="button"
              onClick={() =>
                receive({
                  action: "receive",
                  material: n.material,
                  qty: n.missing,
                })
              }
            >
              Repor {n.material}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

export default function Industry({
  api,
  tick,
  canWrite,
  notify,
  navigate,
}: Props) {
  const [board, setBoard] = useState<Board>();
  const [q, search] = useState(""),
    [term, type] = useState(""),
    [offset, page] = useState(0);
  const [id, select] = useState(() => Number(routeParams().get("op")) || 0);
  const [editing, plan] = useState(false);
  const [sku, product] = useState("COL-100"),
    [qty, amount] = useState("4"),
    [center, station] = useState("A");
  const [dialog, prompt] = useState<Prompt | null>(null);
  const [error, warn] = useState(""),
    [fetchError, fail] = useState(""),
    [pending, wait] = useState(false);
  const [refresh, reload] = useState(0);
  const [snapshot, save] = useState("");
  const guard = useRef(false);
  const key = useRef({ input: "", token: "" });
  const modal = useRef<HTMLDialogElement>(null);
  const detail = useRef<HTMLElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const valid = Number.isInteger(+qty) && +qty > 0 && +qty <= 1000;
  const url =
    "/industry/board?" +
    new URLSearchParams({
      sku,
      qty: valid ? qty : "1",
      q,
      offset: String(offset),
      ...(id ? { id: String(id) } : {}),
    });
  useEffect(() => {
    let active = true;
    const task = setTimeout(
      () =>
        api<Board>(url)
          .then((data) => {
            if (active) {
              setBoard(data);
              save(url);
              fail("");
              wait(false);
              guard.current = false;
            }
          })
          .catch((e) => {
            if (active) {
              fail(err(e));
              wait(false);
              guard.current = false;
            }
          }),
      100,
    );
    return () => {
      active = false;
      clearTimeout(task);
    };
  }, [tick, refresh, url, api]);
  useEffect(() => {
    if (dialog) modal.current?.showModal();
  }, [dialog]);
  useEffect(() => {
    if (error) status.current?.focus();
  }, [error]);
  function focusDetail() {
    requestAnimationFrame(() => detail.current?.focus());
  }
  function open(p: Prompt) {
    warn("");
    prompt(p);
  }
  function close() {
    if (!guard.current) {
      prompt(null);
      warn("");
    }
  }
  async function send(action: Action, data: object) {
    if (guard.current || !canWrite || snapshot !== url || fetchError) return;
    guard.current = true;
    wait(true);
    warn("");
    const input = JSON.stringify([action, data]);
    if (input !== key.current.input)
      key.current = { input, token: crypto.randomUUID() };
    try {
      const result = await api<{ id: number; version: number }>(
        "/industry/" + action,
        data,
        key.current.token,
      );
      key.current.input = "";
      if (action === "plan") {
        type("");
        search("");
        page(0);
        select(result.id);
        plan(false);
      }
      prompt(null);
      reload((n) => n + 1);
      notify(
        action === "release"
          ? "Entrada confirmada no Warehouse."
          : "Produção atualizada.",
      );
      if (action !== "service" && action !== "receive") focusDetail();
    } catch (e) {
      guard.current = false;
      wait(false);
      warn(err(e));
      reload((n) => n + 1);
    }
  }
  function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dialog) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const action = dialog.action;
    if (action === "receive") {
      void send(action, { ...fields, qty: Number(fields.qty) });
      return;
    }
    if (action === "service") {
      const { center, version } = dialog.station;
      void send(action, { center, version, ...fields });
      return;
    }
    const { id, version } = dialog.op;
    void send(action, {
      id,
      version,
      ...fields,
      ...(action === "inspect" ? { approved: Number(fields.approved) } : {}),
    });
  }
  const reloadButton = (
    <button
      className="btn"
      onClick={() => {
        select(0);
        reload((n) => n + 1);
      }}
    >
      Atualizar painel
    </button>
  );
  if (!board)
    return (
      <section className="panel pad">
        {fetchError ? (
          <>
            <p role="alert">{fetchError}</p>
            {reloadButton}
          </>
        ) : (
          <p role="status">Abrindo produção…</p>
        )}
      </section>
    );
  const { selected: op, stats, centers, requirements, items } = board;
  const current = items.find((p) => p.sku === sku),
    line = centers.find((c) => c.center === center)!;
  const planning = canWrite && (editing || (!op && !q && !offset));
  const busy = pending || !!fetchError || url !== snapshot;
  const fault = error ? (
    <p role="alert" tabIndex={-1} ref={status}>
      {error}
    </p>
  ) : null;
  const button = (action: Action, primary = true) =>
    op ? (
      <button
        className={primary ? "primary" : "btn"}
        disabled={busy}
        onClick={() => {
          if (action === "reserve" || action === "start" || action === "finish")
            void send(action, { id: op.id, version: op.version });
          else if (
            action !== "plan" &&
            action !== "receive" &&
            action !== "service"
          )
            open({ action, op });
        }}
      >
        {actions[action]}
      </button>
    ) : null;
  const selectedLine = centers.find((c) => c.center === op?.center);
  function choose(n: number) {
    select(n);
    plan(false);
    warn("");
    focusDetail();
  }
  return (
    <div className="industry">
      <header className="heading">
        <div>
          <h1>Produção industrial</h1>
          <p>Da reserva dos componentes à entrada do lote no Warehouse.</p>
        </div>
        {canWrite && (
          <div className="actions">
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                open({ action: "receive", material: "CPU", qty: 10 })
              }
            >
              <PackagePlus />
              Receber material
            </button>
            <button
              className="primary"
              disabled={pending}
              onClick={() => {
                plan(true);
                warn("");
                focusDetail();
              }}
            >
              <Plus />
              Nova ordem
            </button>
          </div>
        )}
      </header>
      {fetchError && (
        <div className="between">
          <p role="alert">{fetchError}</p>
          {reloadButton}
        </div>
      )}
      <section className="metrics" aria-label="Indicadores acumulados">
        <div>
          <span>Ordens abertas</span>
          <strong>{stats.pending}</strong>
        </div>
        <div>
          <span>Unidades liberadas</span>
          <strong>{stats.delivered}</strong>
        </div>
        <div>
          <span>Aprovação na inspeção</span>
          <strong>
            {stats.inspected
              ? (stats.good / stats.inspected).toLocaleString("pt-BR", {
                  style: "percent",
                  maximumFractionDigits: 1,
                })
              : "—"}
          </strong>
        </div>
        <div>
          <span>Paradas · tempo até reparo</span>
          <strong>
            {stats.stops} · {minutes(Math.floor(stats.lostMs / 60000))}
          </strong>
        </div>
      </section>
      <section className="panel ind-lines" aria-label="Centros de trabalho">
        {centers.map((c) => {
          const last = board.service.find((s) => s.center === c.center);
          return (
            <div className="ind-line" key={c.center}>
              <div className="between">
                <h2>
                  <Factory />
                  Centro {c.center}
                </h2>
                {c.active ? (
                  <button
                    disabled={pending}
                    className={c.stopped ? "changes" : "link"}
                    onClick={() => choose(c.active!)}
                  >
                    {c.stopped ? "Parada" : "Em montagem"} · {code(c.active)}
                  </button>
                ) : (
                  <strong className={c.due ? "changes" : ""}>
                    {c.due ? "Preventiva pendente" : "Disponível"}
                  </strong>
                )}
              </div>
              <p>
                {c.minutes} min por unidade · Carga planejada de{" "}
                {minutes(c.queued)}
              </p>
              <div className="between">
                <small>
                  {c.cycles} un. montadas · Revisão a cada {board.limit} un.
                </small>
                {canWrite && !c.active && (
                  <button
                    className="link"
                    disabled={busy}
                    aria-label={"Preventiva do centro " + c.center}
                    onClick={() => open({ action: "service", station: c })}
                  >
                    <Wrench />
                    Preventiva
                  </button>
                )}
              </div>
              <div className="ind-meter">
                <i
                  style={{
                    width: Math.min(100, (100 * c.cycles) / board.limit) + "%",
                  }}
                />
              </div>
              {last && (
                <small>
                  Última preventiva em {date(last.at)} · {last.note}
                </small>
              )}
            </div>
          );
        })}
      </section>
      <div className="ind-columns">
        <div className="ind-stack">
          <section className="panel">
            <div className="pad ind-stack">
              <h2>Ordens de produção · {board.total}</h2>
              <form
                className="ind-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  search(term.trim());
                  page(0);
                  select(0);
                  plan(false);
                  warn("");
                }}
              >
                <input
                  type="search"
                  aria-label="Pesquisar ordem, SKU ou lote"
                  maxLength={60}
                  placeholder="Ordem, SKU ou lote"
                  value={term}
                  onChange={(e) => type(e.target.value)}
                />
                <button className="btn" disabled={pending}>
                  Buscar
                </button>
              </form>
            </div>
            {!board.orders.length && (
              <p className="pad">
                {q
                  ? "Nenhum resultado. Confira o código ou limpe a busca."
                  : canWrite
                    ? "Crie a primeira ordem para separar os componentes."
                    : "Ainda não há ordens de produção."}
              </p>
            )}
            {board.orders.map((o) => (
              <button
                className="ind-row"
                key={o.id}
                aria-pressed={!planning && op?.id === o.id}
                disabled={pending}
                onClick={() => choose(o.id)}
              >
                <span>
                  <strong>{code(o.id)}</strong>
                  <small>
                    {o.sku} · {o.qty} un.
                  </small>
                </span>
                <span>
                  {stage[o.state]}
                  <small>Centro {o.center}</small>
                </span>
              </button>
            ))}
            {(offset > 0 || board.total > 8) && (
              <div className="pad between">
                <button
                  className="btn"
                  disabled={!offset || pending}
                  onClick={() => {
                    page(offset - 8);
                    select(0);
                    plan(false);
                  }}
                >
                  Anterior
                </button>
                <small>
                  {offset / 8 + 1} de {Math.ceil(board.total / 8)}
                </small>
                <button
                  className="btn"
                  disabled={offset + 8 >= board.total || pending}
                  onClick={() => {
                    page(offset + 8);
                    select(0);
                    plan(false);
                  }}
                >
                  Próxima
                </button>
              </div>
            )}
          </section>
          {board.receipts.length > 0 && (
            <section className="panel pad ind-stack">
              <h2>Últimas entradas de material</h2>
              <div>
                {board.receipts.map((r) => (
                  <div key={r.lot} className="ind-part">
                    <span>
                      {r.name}
                      <small>{r.lot}</small>
                    </span>
                    <div>
                      <strong>{r.free} livres</strong>
                      <small>{r.received} recebidas</small>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
        <section
          className="panel pad ind-stack"
          aria-label="Detalhes da ordem"
          tabIndex={-1}
          ref={detail}
        >
          {!dialog && fault}
          {planning ? (
            <form
              className="ind-stack"
              onSubmit={(e) => {
                e.preventDefault();
                void send("plan", { center, sku, qty: +qty });
              }}
            >
              <div className="between">
                <h2>Planejar montagem</h2>
                {op && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => plan(false)}
                  >
                    Voltar à ordem
                  </button>
                )}
              </div>
              {items.length === 0 ? (
                <>
                  <p>
                    Cadastre o coletor COL-100 ou o leitor LEI-200 no Warehouse
                    para começar.
                  </p>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => navigate("wms")}
                  >
                    Abrir Warehouse
                  </button>
                </>
              ) : (
                <>
                  <label>
                    Produto acabado
                    <select
                      value={sku}
                      onChange={(e) => product(e.target.value)}
                    >
                      {!current && (
                        <option value={sku} disabled>
                          Escolha o produto
                        </option>
                      )}
                      {items.map((p) => (
                        <option key={p.sku} value={p.sku}>
                          {p.sku} · {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {current && (
                    <small>
                      {current.stock - current.reserved} un. livres no Warehouse
                    </small>
                  )}
                  <div className="ind-quantity">
                    <label>
                      Quantidade
                      <input
                        type="number"
                        required
                        min={1}
                        max={1000}
                        value={qty}
                        onChange={(e) => amount(e.target.value)}
                      />
                    </label>
                    <label>
                      Centro de trabalho
                      <select
                        value={center}
                        onChange={(e) => station(e.target.value)}
                      >
                        {centers.map((c) => (
                          <option key={c.center} value={c.center}>
                            Centro {c.center} · {c.minutes} min/un.
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {valid && current && (
                    <p>
                      Esta ordem exige {minutes(+qty * line.minutes)} de
                      montagem. A carga do centro passará a{" "}
                      {minutes(+qty * line.minutes + line.queued)}.
                    </p>
                  )}
                  {valid && current && snapshot === url && (
                    <Materials items={requirements} receive={open} />
                  )}
                  <div className="actions">
                    <button
                      className="primary"
                      disabled={busy || !valid || !current}
                    >
                      Criar ordem
                    </button>
                    <small>A reserva acontece na etapa seguinte.</small>
                  </div>
                </>
              )}
            </form>
          ) : op ? (
            <>
              <div className="between">
                <h2>
                  {code(op.id)} · {op.sku}
                </h2>
                <strong
                  className={op.state === "stopped" ? "changes" : "approved"}
                >
                  {stage[op.state]}
                </strong>
              </div>
              <p>
                {op.qty} un. · Centro {op.center} · {minutes(op.minutes)}{" "}
                previstos · {date(op.created)}
              </p>
              {op.state === "planned" && (
                <Materials
                  items={board.needs}
                  receive={canWrite ? open : undefined}
                />
              )}
              {op.state === "reserved" && (
                <p>Ao iniciar, os materiais reservados serão consumidos.</p>
              )}
              {op.state === "stopped" && (
                <p className="changes">
                  Produção interrompida. Registre o reparo antes de concluir o
                  lote.
                </p>
              )}
              {op.state === "quality" && (
                <p>
                  Confira o funcionamento de cada unidade antes de liberar o
                  lote.
                </p>
              )}
              {op.approved !== null && (
                <strong>
                  {lot(op.id)} · {op.approved} aprovadas ·{" "}
                  {op.qty - op.approved} rejeitadas
                </strong>
              )}
              {canWrite && (
                <div className="actions">
                  {op.state === "planned" &&
                    !board.needs.some((n) => n.missing) &&
                    button("reserve")}
                  {op.state === "reserved" &&
                    (selectedLine?.active || selectedLine?.due ? (
                      <p className="changes">
                        {selectedLine.active
                          ? "Centro ocupado. Aguarde a conclusão da outra montagem."
                          : "Registre a preventiva para iniciar."}
                      </p>
                    ) : (
                      button("start")
                    ))}
                  {["reserved", "planned"].includes(op.state) &&
                    button("cancel", false)}
                  {op.state === "running" && (
                    <>
                      {button("finish")}
                      {button("stop", false)}
                    </>
                  )}
                  {op.state === "stopped" && button("repair")}
                  {op.state === "quality" && button("inspect")}
                  {op.state === "approved" && button("release")}
                </div>
              )}
              {op.state === "released" && (
                <div className="between">
                  <p>
                    Saldo livre de{" "}
                    {items.find((i) => i.sku === op.sku)!.stock -
                      items.find((i) => i.sku === op.sku)!.reserved}{" "}
                    un. no Warehouse.
                  </p>
                  <button className="btn" onClick={() => navigate("wms")}>
                    Abrir Warehouse
                  </button>
                </div>
              )}
              {board.allocations.length > 0 && (
                <section className="ind-materials">
                  <h3>
                    {op.state === "reserved"
                      ? "Lotes reservados"
                      : op.state === "cancelled"
                        ? "Reservas devolvidas"
                        : "Lotes consumidos"}
                  </h3>
                  {board.allocations.map((a) => (
                    <div className="ind-part" key={a.lot}>
                      <span>
                        {a.name}
                        <small>{a.lot}</small>
                      </span>
                      <strong>{a.qty} un.</strong>
                    </div>
                  ))}
                </section>
              )}
              <h3>Histórico da ordem</h3>
              <ol className="ind-log">
                {board.history.map((h, i) => (
                  <li key={i}>
                    {h.note}
                    <small>
                      {date(h.at)} · {h.actor}
                    </small>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p>Selecione uma ordem para consultar o histórico de produção.</p>
          )}
        </section>
      </div>
      {dialog && (
        <dialog
          ref={modal}
          aria-labelledby="ind-prompt"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <form onSubmit={confirm}>
            <header>
              <h2 id="ind-prompt">{actions[dialog.action]}</h2>
              <button
                type="button"
                aria-label="Fechar"
                disabled={pending}
                onClick={close}
              >
                <X />
              </button>
            </header>
            <div className="inner">
              {"op" in dialog && (
                <strong>
                  {code(dialog.op.id)} · {dialog.op.qty} un. de {dialog.op.sku}
                </strong>
              )}
              {dialog.action === "receive" && (
                <>
                  <label>
                    Material
                    <select name="material" defaultValue={dialog.material}>
                      {requirements.map((n) => (
                        <option key={n.material} value={n.material}>
                          {n.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Lote do fornecedor
                    <input
                      name="lot"
                      required
                      minLength={2}
                      maxLength={30}
                      placeholder="Ex. B-2026.01"
                    />
                  </label>
                  <small>
                    Use letras sem acento, números, ponto e hífen. O código deve
                    ser único.
                  </small>
                  <label>
                    Quantidade recebida
                    <input
                      type="number"
                      name="qty"
                      required
                      min={1}
                      max={1000}
                      defaultValue={Math.min(dialog.qty, 1000)}
                    />
                  </label>
                </>
              )}
              {dialog.action === "release" && (
                <p>
                  Confirma a entrada de {dialog.op.approved} un. do lote{" "}
                  {lot(dialog.op.id)} no estoque?
                </p>
              )}
              {dialog.action === "inspect" && (
                <>
                  <label>
                    Unidades aprovadas
                    <input
                      name="approved"
                      type="number"
                      required
                      min={0}
                      max={dialog.op.qty}
                    />
                  </label>
                  <p>
                    As demais unidades serão rejeitadas. Essa decisão encerra a
                    inspeção.
                  </p>
                </>
              )}
              {dialog.action === "cancel" && (
                <p>
                  Esta ordem será encerrada e eventuais reservas serão
                  devolvidas.
                </p>
              )}
              {dialog.action === "service" && (
                <p>
                  Centro {dialog.station.center} · A revisão zera o contador de
                  unidades desde a última preventiva.
                </p>
              )}
              {["stop", "service", "repair"].includes(dialog.action) && (
                <label>
                  {dialog.action === "stop"
                    ? "Motivo da parada"
                    : "Serviço realizado"}
                  <input
                    required
                    name={dialog.action === "stop" ? "reason" : "note"}
                    minLength={3}
                    maxLength={140}
                  />
                </label>
              )}
              {fault}
              {fetchError && <p role="alert">{fetchError}</p>}
              <div className="actions">
                <button className="primary" disabled={busy}>
                  {actions[dialog.action]}
                </button>
                <button
                  className="btn"
                  type="button"
                  disabled={pending}
                  onClick={close}
                >
                  Voltar
                </button>
              </div>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
