import { selectedOrder } from "./reference";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { Plus, X, Search, RefreshCw } from "lucide-react";
import {
  date,
  err,
  money,
  orderNo,
  type Props,
  type Api,
  type Order,
  type Product,
} from "../shared.ts";
import "./logistics.css";
type Row = Product &
  Order & {
    kind: string;
    at: number;
    orderId: number | null;
    note: string;
    actor: string;
  };
export function useLogistics<T>(api: Api, tick: number, prefix: string) {
  const [q, setQ] = useState(selectedOrder),
    [status, filter] = useState(""),
    [page, setPage] = useState(0),
    [retry, update] = useState(0);
  const [error, fail] = useState(""),
    [busy, wait] = useState(true);
  type List = { stats: Record<string, number>; items: T[]; total: number };
  const [result, show] = useState<List>();
  useEffect(() => {
    let valid = true;
    wait(true);
    fail("");
    const params = new URLSearchParams({
      q,
      status,
      offset: String(page * 15),
    });
    const timer = setTimeout(
      () => {
        api<List>(prefix + "?" + params)
          .then((res) => {
            if (valid) {
              if (!res.items.length && page && res.total <= page * 15)
                setPage(Math.max(0, Math.ceil(res.total / 15) - 1));
              else show(res);
            }
          })
          .catch((e) => {
            if (valid) fail(err(e));
          })
          .finally(() => {
            if (valid) wait(false);
          });
      },
      q ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      valid = false;
    };
  }, [api, prefix, status, q, page, tick, retry]);
  function reset(s = "") {
    filter(s);
    setPage(0);
    setQ("");
    show(undefined);
    update((i) => i + 1);
  }
  const refresh = () => update((i) => i + 1);
  return {
    result,
    reset,
    status,
    busy,
    search: (
      <label className="lg-search">
        <Search />
        <input
          type="search"
          placeholder="Buscar"
          aria-label="Buscar registros"
          value={q}
          maxLength={100}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
        />
      </label>
    ),
    refresh: (
      <button className="btn" disabled={busy} onClick={refresh}>
        <RefreshCw />
        Atualizar
      </button>
    ),
    display: (rows: ReactNode) =>
      error ? (
        <p className="empty" role="alert">
          {error}
        </p>
      ) : !result?.items.length ? (
        <p className="empty">
          {busy ? "Consultando…" : "Nenhum registro encontrado."}
        </p>
      ) : (
        <>
          <div className="lg-list" aria-busy={busy} inert={busy}>
            {rows}
          </div>
          <div className="lg-foot">
            <span>
              {page * 15 + 1}–{page * 15 + result.items.length} de{" "}
              {result.total}
            </span>
            <button
              className="btn"
              disabled={!page || busy}
              onClick={() => setPage(page - 1)}
            >
              Anterior
            </button>
            <button
              className="btn"
              disabled={busy || (page + 1) * 15 >= result.total}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </button>
          </div>
        </>
      ),
  };
}
export function Modal({
  title,
  close,
  save,
  children,
}: {
  title: string;
  close: () => void;
  save?: (form: FormData, key: string) => Promise<void>;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    key = useRef(crypto.randomUUID());
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [dirty, mark] = useState(false);
  const leave = () => {
    if (!busy && (!dirty || confirm("Descartar o preenchimento?"))) close();
  };
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="lg-modal"
      ref={dialog}
      aria-labelledby="lg-title"
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
    >
      <header>
        <h2 id="lg-title">{title}</h2>
        <button aria-label="Fechar" disabled={busy} onClick={leave}>
          <X />
        </button>
      </header>
      <form
        className="inner"
        onChange={() => {
          mark(true);
          key.current = crypto.randomUUID();
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!save || busy) return;
          wait(true);
          fail("");
          try {
            await save(new FormData(e.currentTarget), key.current);
          } catch (e) {
            fail(err(e));
          } finally {
            wait(false);
          }
        }}
      >
        <fieldset disabled={busy}>{children}</fieldset>
        {error && <p role="alert">{error}</p>}
        {save && (
          <div className="actions">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={leave}
            >
              Voltar
            </button>
            <button className="primary" disabled={busy}>
              {busy ? "Gravando…" : "Confirmar"}
            </button>
          </div>
        )}
      </form>
    </dialog>
  );
}
const actions = {
  create: "Novo produto",
  receive: "Registrar entrada",
  reserve: "Reservar",
  release: "Liberar",
  pick: "Separar",
};
const movement: Record<string, string> = {
  opening: "Saldo inicial",
  receive: "Entrada",
  reserve: "Reserva",
  release: "Liberação",
  pick: "Separação",
  ship: "Saída",
};
const tabs = {
  orders: "Separação",
  products: "Estoque",
  history: "Movimentações",
};
const stages: Record<string, string> = {
  confirmed: "A reservar",
  reserved: "Em reserva",
  picked: "Separado",
};
function cents(input: string) {
  if (
    !/^(\d{1,6}|\d{1,3}\.\d{3})(,\d{1,2})?$/.test(input) &&
    !/^\d{1,6}\.\d{1,2}$/.test(input)
  )
    throw Error("Informe o preço como 129,90.");
  const [int, dec = ""] = (
    /^\d+\.\d{1,2}$/.test(input)
      ? input
      : input.replaceAll(".", "").replace(",", ".")
  ).split(".");
  return Number(int) * 100 + Number(dec.padEnd(2, "0"));
}
export default function Warehouse({
  api,
  tick,
  notify,
  canWrite,
  navigate,
  actor,
}: Props) {
  const [tab, select] = useState<keyof typeof tabs>("orders");
  const [modal, edit] = useState<{ op: keyof typeof actions; r?: Row }>();
  const v = useLogistics<Row>(api, tick, "/wms/" + tab);
  const stats = v.result?.stats;
  const goto = (key: keyof typeof tabs, status = "") => {
    select(key);
    v.reset(status);
  };
  const link = actor.role === "admin" || actor.role === "viewer";
  const r = modal?.r;
  return (
    <>
      <div className="heading">
        <div>
          <h1>EDY Warehouse</h1>
          <p>Estoque, reservas e separação de pedidos</p>
        </div>
        <div className="actions">
          {v.refresh}
          {canWrite && (
            <button className="primary" onClick={() => edit({ op: "create" })}>
              <Plus />
              Novo produto
            </button>
          )}
        </div>
      </div>
      <div className="panel metrics">
        {[
          ["confirmed", "A reservar", "Pedidos confirmados"],
          ["waiting", "Em reserva", "Aguardam separação"],
          ["picked", "Separados", "Para expedição"],
          [
            "stock",
            "Saldo físico",
            stats
              ? stats.reserved.toLocaleString("pt-BR") +
                (stats.reserved === 1 ? " un. reservada" : " un. reservadas")
              : "Unidades",
          ],
        ].map(([key, title, note]) => (
          <button
            key={key}
            onClick={() =>
              key === "stock"
                ? goto("products")
                : goto("orders", key === "waiting" ? "reserved" : key)
            }
          >
            <span>{title}</span>
            <strong>{stats?.[key]?.toLocaleString("pt-BR") ?? "—"}</strong>
            <small>{note}</small>
          </button>
        ))}
      </div>
      <section className="panel lg-panel">
        <div className="filters">
          {(Object.keys(tabs) as (keyof typeof tabs)[]).map((t) => (
            <button
              className="lg-tab"
              aria-pressed={tab === t}
              key={t}
              onClick={() => goto(t)}
            >
              {tabs[t]}
            </button>
          ))}
          {tab === "orders" && (
            <select
              aria-label="Etapa de separação"
              value={v.status}
              onChange={(e) => v.reset(e.target.value)}
            >
              <option value="">Todas as etapas</option>
              {Object.entries(stages).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          )}
          {v.search}
        </div>
        {v.display(
          v.result?.items.map((row) => (
            <div className="lg-row" key={row.id}>
              {tab === "orders" ? (
                <>
                  <div>
                    <strong>{row.customer}</strong>
                    <small>
                      {orderNo(row.id)} · {row.city}
                    </small>
                  </div>
                  <div>
                    {row.name}
                    <small>
                      {row.sku} · {row.location}
                    </small>
                  </div>
                  <div>
                    {row.qty} un.
                    <small>
                      {(row.stock - row.reserved).toLocaleString("pt-BR")}{" "}
                      {row.stock - row.reserved === 1 ? "livre" : "livres"}
                    </small>
                  </div>
                  <div className={"lg-stage " + row.status}>
                    {stages[row.status]}
                    {row.status === "confirmed" &&
                      row.qty > row.stock - row.reserved && (
                        <small>Saldo insuficiente</small>
                      )}
                  </div>
                  <div className="actions">
                    {canWrite && row.status === "confirmed" && (
                      <button
                        className="btn"
                        disabled={row.qty > row.stock - row.reserved}
                        onClick={() => edit({ op: "reserve", r: row })}
                      >
                        Reservar
                      </button>
                    )}
                    {canWrite && row.status === "reserved" && (
                      <>
                        <button
                          className="link"
                          onClick={() => edit({ op: "release", r: row })}
                        >
                          Liberar
                        </button>
                        <button
                          className="btn"
                          onClick={() => edit({ op: "pick", r: row })}
                        >
                          Separar
                        </button>
                      </>
                    )}
                    {link && row.status === "picked" && (
                      <button
                        className="link"
                        onClick={() => navigate("tms", row.id)}
                      >
                        Logística
                      </button>
                    )}
                  </div>
                </>
              ) : tab === "products" ? (
                <>
                  <div>
                    <strong>{row.name}</strong>
                    <small>
                      {row.sku} · {row.location}
                    </small>
                  </div>
                  <div>
                    {money(row.cents)}
                    <small>Preço unitário</small>
                  </div>
                  <div>
                    {row.stock} un.<small>{row.reserved} reservadas</small>
                  </div>
                  <div className="lg-stage picked">
                    {row.stock - row.reserved}
                    <small>Disponíveis</small>
                  </div>
                  <div className="actions">
                    {canWrite && (
                      <button
                        className="btn"
                        onClick={() => edit({ op: "receive", r: row })}
                      >
                        Registrar entrada
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <strong>{movement[row.kind]}</strong>
                    <small>
                      {date(row.at)} · {row.actor}
                    </small>
                  </div>
                  <div>
                    {row.name}
                    <small>
                      {row.sku}
                      {row.orderId && " · " + orderNo(row.orderId)}
                    </small>
                  </div>
                  <div>
                    {row.qty} un.<small>Movimentadas</small>
                  </div>
                  <div>
                    {row.stock} físicas<small>{row.reserved} reservadas</small>
                  </div>
                  <div>{row.note}</div>
                </>
              )}
            </div>
          )),
        )}
      </section>
      {modal && (
        <Modal
          title={actions[modal.op]}
          close={() => edit(undefined)}
          save={async (f, key) => {
            let data: Record<string, unknown> = r
              ? { id: r.id, version: r.version }
              : {
                  sku: f.get("sku"),
                  name: f.get("name"),
                  location: f.get("location"),
                  cents: cents(String(f.get("price")).trim()),
                };
            if (modal.op === "create" || modal.op === "receive")
              data.qty = Number(f.get("qty"));
            if (modal.op === "receive") data.note = f.get("note");
            await api("/wms/" + modal.op, data, key);
            if (modal.op === "create") goto("products");
            if (
              modal.op === "reserve" ||
              modal.op === "pick" ||
              modal.op === "release"
            )
              goto("orders");
            edit(undefined);
            notify(
              modal.op === "create"
                ? "Produto cadastrado."
                : movement[modal.op] + " registrada.",
            );
          }}
        >
          {r && (
            <p>
              <b>{r.name}</b> · {r.sku} · {r.location}
            </p>
          )}
          {modal.op === "create" && (
            <>
              <label>
                Nome do produto
                <input name="name" maxLength={100} required />
              </label>
              <label>
                SKU
                <input name="sku" maxLength={40} required />
              </label>
              <label>
                Endereço no armazém
                <input name="location" maxLength={50} required />
              </label>
              <label>
                Preço unitário em reais
                <input
                  inputMode="decimal"
                  placeholder="129,90"
                  name="price"
                  required
                />
              </label>
            </>
          )}
          {modal.op === "receive" && (
            <label>
              Origem da entrada
              <input
                name="note"
                placeholder="Documento ou fornecedor"
                required
                maxLength={160}
              />
            </label>
          )}
          {modal.op === "receive" || modal.op === "create" ? (
            <label>
              {modal.op === "create"
                ? "Estoque inicial"
                : "Quantidade recebida"}
              <input
                type="number"
                name="qty"
                min={modal.op === "create" ? 0 : 1}
                max={1000000}
                required
              />
            </label>
          ) : (
            r && (
              <>
                <h3>
                  {orderNo(r.id)} · {r.qty} un.
                </h3>
                <p>
                  {modal.op === "pick"
                    ? "Confirme a conferência física. O pedido seguirá para a logística."
                    : modal.op === "reserve"
                      ? "Esta quantidade ficará indisponível para outros pedidos."
                      : "O pedido voltará à fila e as unidades ficarão disponíveis."}
                </p>
              </>
            )
          )}
        </Modal>
      )}
    </>
  );
}
