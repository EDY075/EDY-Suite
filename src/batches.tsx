import { useState, useEffect, useRef, type FormEvent } from "react";
import { Plus, X, Layers, PackageCheck } from "lucide-react";
import {
  type Api,
  type Props,
  areaName,
  allowed,
  stageName,
  money,
  date,
  orderNo,
  err,
} from "../shared.ts";
import type {
  BatchCatalog,
  BatchDetail,
  BatchLine,
  BatchList,
} from "../server/batches.ts";
import { selectedOrder } from "./reference";
import "./batches.css";

const returnsLabel = (units: number) =>
  units + " " + (units === 1 ? "un. devolvida" : "un. devolvidas");
const groupCode = (id: number) => "AG-" + String(id).padStart(5, "0");

function useBatch<T>(api: Api, url: string, tick: number) {
  const [state, set] = useState<{ url: string; data?: T; error?: string }>({
    url: "",
  });
  const [retry, reload] = useState(0);
  useEffect(() => {
    if (!url) return;
    let active = true;
    const timer = setTimeout(
      () => {
        api<T>("/batches/" + url)
          .then((data) => {
            if (active) set({ url, data });
          })
          .catch((e) => {
            if (active) set({ url, error: err(e) });
          });
      },
      url.startsWith("list?") ? 140 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, url, tick, retry]);
  const data = state.url === url ? state.data : undefined;
  const feedback =
    state.url === url && state.error ? (
      <div className="pad between">
        <p role="alert">{state.error}</p>
        <button className="btn" onClick={() => reload(retry + 1)}>
          Tentar novamente
        </button>
      </div>
    ) : (
      <p className="empty" role="status">
        Carregando…
      </p>
    );
  return { data, feedback };
}

function Pager({
  total,
  page,
  change,
}: {
  total: number;
  page: number;
  change: (page: number) => void;
}) {
  if (total <= 10 && page === 1) return null;
  return (
    <div className="pad between bt-border">
      <button
        className="btn"
        disabled={page <= 1}
        onClick={() => change(page - 1)}
      >
        Anterior
      </button>
      <small>
        Página {page} de {Math.ceil(total / 10)}
      </small>
      <button
        className="btn"
        disabled={page * 10 >= total}
        onClick={() => change(page + 1)}
      >
        Próxima
      </button>
    </div>
  );
}

type Draft = { uid: number; productId: number; qty: string };
const makeLine = (uid: number): Draft => ({ uid, productId: 0, qty: "1" });

function BatchDialog({
  api,
  notify,
  line,
  close,
  created,
}: Pick<Props, "api" | "notify"> & {
  line?: BatchLine;
  close: () => void;
  created: (id: number) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const key = useRef(crypto.randomUUID());
  const next = useRef(3);
  const catalog = useBatch<BatchCatalog>(api, line ? "" : "catalog", 0);
  const [lines, edit] = useState<Draft[]>([makeLine(1), makeLine(2)]);
  const [customer, name] = useState(""),
    [city, place] = useState(""),
    [qty, amount] = useState("1");
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const subtotal = (l: Draft) =>
    (catalog.data?.products.find((p) => p.id === l.productId)?.cents || 0) *
    Number(l.qty);
  const max = line ? line.qty - line.returned : 0;
  const validQty = (q: string, n: number) =>
    Number.isInteger(Number(q)) && Number(q) > 0 && Number(q) <= n;
  const update = (uid: number, change: Partial<Draft>) =>
    edit((items) =>
      items.map((l) => (l.uid === uid ? { ...l, ...change } : l)),
    );
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    const payload = line
      ? {
          id: line.id,
          version: line.version,
          qty: Number(qty),
          reason: f.get("reason"),
        }
      : {
          customer,
          city,
          lines: lines.map((l) => ({
            productId: l.productId,
            qty: Number(l.qty),
          })),
        };
    wait(true);
    fail("");
    try {
      const result = await api<{ id: number }>(
        "/batches/" + (line ? "return" : "create"),
        payload,
        key.current,
      );
      if (!line) created(result.id);
      notify(
        line
          ? "Devolução registrada e estoque atualizado"
          : groupCode(result.id) + " criado com " + lines.length + " parcelas",
      );
      close();
    } catch (e) {
      fail(err(e));
      wait(false);
    }
  }
  return (
    <dialog
      ref={modal}
      className="bt-dialog"
      aria-labelledby="bt-title"
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <header>
        <h2 id="bt-title">{line ? "Registrar devolução" : "Novo grupo"}</h2>
        <button aria-label="Fechar" disabled={busy} onClick={close}>
          <X />
        </button>
      </header>
      <form className="inner" onSubmit={submit}>
        {line ? (
          <>
            <div className="stack">
              <h3>
                {orderNo(line.id)} · {line.name}
              </h3>
              <p>
                {line.sku} · Entrega de {line.qty} un. ·{" "}
                {returnsLabel(line.returned)}
              </p>
            </div>
            <label>
              Quantidade recebida de volta
              <input
                type="number"
                min={1}
                max={max}
                value={qty}
                required
                disabled={busy}
                onChange={(e) => amount(e.target.value)}
              />
            </label>
            <label>
              Motivo da devolução
              <textarea
                name="reason"
                minLength={5}
                maxLength={240}
                rows={3}
                disabled={busy}
                required
              />
            </label>
            <div className="bt-preview">
              <b>
                {validQty(qty, max)
                  ? money(Number(qty) * line.unitCents)
                  : "Confira a quantidade"}
              </b>
              <p>
                Confirme apenas produtos já conferidos e aptos para venda. As
                unidades voltam ao estoque disponível. O registro não emite
                reembolso.
              </p>
            </div>
            <label className="bt-confirm">
              <input type="checkbox" required disabled={busy} />
              Conferi os produtos recebidos
            </label>
            <button type="submit" className="primary" disabled={busy}>
              Confirmar devolução
            </button>
          </>
        ) : catalog.data ? (
          <>
            <div className="bt-fields">
              <label>
                Cliente
                <input
                  list="bt-clients"
                  required
                  minLength={2}
                  maxLength={120}
                  value={customer}
                  disabled={busy}
                  onChange={(e) => {
                    const value = e.target.value;
                    name(value);
                    const match = catalog.data?.clients.filter(
                      (c) => c.name === value,
                    );
                    if (match?.length === 1) place(match[0].city);
                  }}
                />
              </label>
              <datalist id="bt-clients">
                {catalog.data.clients.map((c, i) => (
                  <option key={i} value={c.name}>
                    {c.city}
                  </option>
                ))}
              </datalist>
              <label>
                Cidade
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={city}
                  disabled={busy}
                  onChange={(e) => place(e.target.value)}
                />
              </label>
            </div>
            <p>
              Cada parcela terá um pedido e um rastreio próprios. Repita um
              produto para dividir a entrega.
            </p>
            {!catalog.data.products.length && (
              <p role="alert">
                Cadastre um produto no Warehouse antes de criar o grupo.
              </p>
            )}
            {lines.map((l, i) => (
              <div key={l.uid} className="bt-draft">
                <label>
                  Produto {i + 1}
                  <select
                    value={l.productId || ""}
                    required
                    disabled={busy}
                    onChange={(e) =>
                      update(l.uid, { productId: Number(e.target.value) })
                    }
                  >
                    <option value="">Escolha o produto</option>
                    {catalog.data?.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} · {p.name} · {money(p.cents)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Unidades {i + 1}
                  <input
                    type="number"
                    required
                    min={1}
                    max={10000}
                    value={l.qty}
                    disabled={busy}
                    onChange={(e) => update(l.uid, { qty: e.target.value })}
                  />
                </label>
                <div className="between">
                  <b>
                    {l.productId && validQty(l.qty, 10000)
                      ? money(subtotal(l))
                      : "—"}
                  </b>
                  {lines.length > 2 && (
                    <button
                      className="danger"
                      type="button"
                      aria-label={"Remover parcela " + (i + 1)}
                      disabled={busy}
                      onClick={() => edit(lines.filter((x) => x.uid !== l.uid))}
                    >
                      Remover
                    </button>
                  )}
                </div>
              </div>
            ))}
            <div className="between">
              <button
                type="button"
                className="btn"
                disabled={busy || lines.length >= 20}
                onClick={() => edit([...lines, makeLine(next.current++)])}
              >
                <Plus />
                Adicionar parcela
              </button>
              <div>
                <small>Total de {lines.length} parcelas</small>
                <b aria-live="polite">
                  {lines.every((l) => l.productId && validQty(l.qty, 10000))
                    ? money(lines.reduce((n, l) => n + subtotal(l), 0))
                    : "Preencha todas as parcelas"}
                </b>
              </div>
            </div>
            <button
              className="primary"
              type="submit"
              disabled={busy || !catalog.data.products.length}
            >
              Criar grupo
            </button>
          </>
        ) : (
          catalog.feedback
        )}
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  );
}

function Detail({
  actor,
  api,
  canWrite,
  tick,
  navigate,
  id,
  receive,
}: Props & { id: number; receive: (l: BatchLine) => void }) {
  const [page, change] = useState(1);
  const { data, feedback } = useBatch<BatchDetail>(
    api,
    "detail?id=" + id + "&page=" + page,
    tick,
  );
  if (!data) return feedback;
  const { group: g } = data;
  const returns = canWrite && (actor.role === "admin" || actor.role === "tms");
  return (
    <>
      <section className="panel">
        <div className="pad between">
          <div className="stack">
            <h2>
              {groupCode(g.id)} · {g.customer}
            </h2>
            <p>
              {g.city} · {date(g.createdAt)}
            </p>
          </div>
          <span className="tag">{g.status}</span>
        </div>
        <div className="bt-totals bt-border">
          <div>
            <small>Parcelas entregues</small>
            <b>
              {g.delivered} de {g.active}
            </b>
            <small>
              {g.inTransit} em trânsito · {g.parcels - g.active}{" "}
              {g.parcels - g.active === 1 ? "cancelada" : "canceladas"}
            </small>
          </div>
          <div>
            <small>Valor bruto</small>
            <b>{money(g.gross)}</b>
            <small>{g.units} un. em parcelas válidas</small>
          </div>
          <div>
            <small>Devoluções</small>
            <b>{money(g.refund)}</b>
            <small>{returnsLabel(g.returned)}</small>
          </div>
          <div>
            <small>Valor líquido</small>
            <b>{money(g.net)}</b>
            <small>Exclui cancelamentos e devoluções</small>
          </div>
        </div>
      </section>
      <section className="panel bt-panel">
        <h2 className="pad">Parcelas do pedido</h2>
        {data.lines.map((l) => {
          const target =
            l.status === "cancelled"
              ? "sales"
              : l.status === "confirmed" || l.status === "reserved"
                ? "wms"
                : "tms";
          return (
            <div className="bt-row bt-border" key={l.id}>
              <div>
                <b>{l.name}</b>
                <small>
                  {orderNo(l.id)} · {l.sku}
                </small>
              </div>
              <div>
                <b>{money(l.qty * l.unitCents)}</b>
                <small>
                  {l.qty} × {money(l.unitCents)}
                </small>
              </div>
              <div>
                <span className={"bt-state " + l.status}>
                  {stageName[l.status]}
                </span>
                <small>{returnsLabel(l.returned)}</small>
              </div>
              <div className="actions">
                {allowed(actor.role, target) && (
                  <button
                    className="link"
                    onClick={() => navigate(target, l.id)}
                  >
                    {areaName[target]}
                  </button>
                )}
                {returns && l.status === "delivered" && l.returned < l.qty && (
                  <button className="btn" onClick={() => receive(l)}>
                    Registrar devolução
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <p className="pad bt-border">
          O Intelligence conta cada parcela válida uma vez pelo valor bruto. O
          valor líquido deste grupo considera as devoluções.
        </p>
      </section>
      <section className="panel bt-panel">
        <h2 className="pad">Histórico de devoluções</h2>
        {!data.history.length && (
          <p className="pad bt-border">
            Nenhuma devolução registrada neste grupo.
          </p>
        )}
        {data.history.map((r) => (
          <div className="bt-return bt-border" key={r.id}>
            <div>
              <b>
                {orderNo(r.orderId)} · {r.qty} un.
              </b>
              <small>
                {date(r.at)} · {r.actor}
              </small>
            </div>
            <p>{r.reason}</p>
            <b>{money(r.value)}</b>
          </div>
        ))}
        <Pager total={data.historyTotal} page={page} change={change} />
      </section>
    </>
  );
}

export default function Batches(props: Props) {
  const { actor, canWrite, api, tick, notify } = props;
  const [q, search] = useState(selectedOrder),
    [page, change] = useState(1),
    [id, open] = useState(0),
    [dialog, edit] = useState<BatchLine | "new">();
  const { data, feedback } = useBatch<BatchList>(
    api,
    id ? "" : "list?page=" + page + "&q=" + encodeURIComponent(q),
    tick,
  );
  function select(i: number) {
    open(i);
    window.scrollTo(0, 0);
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>Pedidos agrupados</h1>
          <p>
            Produtos de uma venda com entregas independentes e devoluções por
            parcela.
          </p>
        </div>
        <div className="actions">
          {id > 0 ? (
            <button className="btn" onClick={() => select(0)}>
              Voltar aos grupos
            </button>
          ) : (
            canWrite &&
            ["sales", "admin"].includes(actor.role) && (
              <button className="primary" onClick={() => edit("new")}>
                <Plus />
                Novo grupo
              </button>
            )
          )}
        </div>
      </div>
      {id ? (
        <Detail {...props} id={id} receive={edit} />
      ) : (
        <section className="panel bt-panel">
          <div className="filters">
            <h2 className="actions">
              <Layers />
              Grupos <span>{data?.total}</span>
            </h2>
            <input
              aria-label="Pesquisar grupos"
              className="bt-search"
              type="search"
              value={q}
              maxLength={120}
              placeholder="Cliente, cidade, grupo, pedido ou SKU"
              onChange={(e) => {
                search(e.target.value);
                change(1);
              }}
            />
          </div>
          {!data ? (
            feedback
          ) : !data.total ? (
            <div className="empty bt-border">
              <PackageCheck />
              <h3>
                {q
                  ? "Nenhum grupo encontrado"
                  : "Ainda não há pedidos agrupados"}
              </h3>
              <p>
                {q
                  ? "Confira o código ou tente outro cliente."
                  : canWrite && ["admin", "sales"].includes(actor.role)
                    ? "Use Novo grupo para reunir os produtos de uma venda."
                    : "Os grupos aparecerão aqui após o cadastro comercial."}
              </p>
            </div>
          ) : (
            <>
              {data.items.map((g) => (
                <div className="bt-row bt-border" key={g.id}>
                  <div>
                    <b>{g.customer}</b>
                    <small>
                      {groupCode(g.id)} · {g.city}
                    </small>
                  </div>
                  <div>
                    <b>{money(g.net)}</b>
                    <small>
                      {g.units} un. · {returnsLabel(g.returned)}
                    </small>
                  </div>
                  <div>
                    <b className="bt-state">{g.status}</b>
                    <small>
                      {g.active > 0
                        ? "Entregas · " + g.delivered + " de " + g.active
                        : "Todas as parcelas canceladas"}
                    </small>
                  </div>
                  <div className="actions">
                    <button className="btn" onClick={() => select(g.id)}>
                      Abrir grupo
                    </button>
                  </div>
                </div>
              ))}
              <Pager total={data.total} page={page} change={change} />
            </>
          )}
        </section>
      )}
      {dialog && (
        <BatchDialog
          api={api}
          notify={notify}
          line={dialog === "new" ? undefined : dialog}
          close={() => edit(undefined)}
          created={(i) => {
            search("");
            change(1);
            select(i);
          }}
        />
      )}
    </>
  );
}
