import { selectedOrder, routeParams } from "./reference";
import { useRef, useState, useEffect } from "react";
import { Plus, Upload, X, Search } from "lucide-react";
import {
  date,
  money,
  err,
  orderNo,
  stageName,
  type Order,
  type Product,
  type Props,
} from "../shared.ts";
type Row = Order & { sku: string; job: string | null; sent: number };
type Data = {
  orders: Row[];
  products: Product[];
  clients: { name: string; city: string }[];
  total: number;
};
type Modal = "new" | "import" | "cancel" | "send";
export default function Sales({ api, notify, demo, tick, canWrite }: Props) {
  const [data, set] = useState<Data>(),
    [error, fail] = useState(""),
    [q, query] = useState(selectedOrder),
    [filter, search] = useState(selectedOrder),
    [page, to] = useState(1),
    [modal, open] = useState<Modal>(),
    [row, pick] = useState<Row>(),
    [busy, wait] = useState(false),
    [csv, put] = useState("");
  const [customer, name] = useState(""),
    [city, place] = useState(""),
    [product, choose] = useState(0),
    [qty, amount] = useState(1);
  const dialog = useRef<HTMLDialogElement>(null),
    key = useRef(crypto.randomUUID());
  useEffect(() => {
    let live = true;
    api<Data>("/sales/list?page=" + page + "&q=" + encodeURIComponent(q))
      .then((d) => {
        if (live) set(d);
      })
      .catch((e) => {
        if (live) fail(err(e));
      });
    return () => {
      live = false;
    };
  }, [api, page, q, tick]);
  function show(m: Modal, r?: Row) {
    key.current = crypto.randomUUID();
    pick(r);
    fail("");
    put("");
    name("");
    place("");
    choose(0);
    amount(1);
    open(m);
    dialog.current?.showModal();
  }
  useEffect(() => {
    if (canWrite && routeParams().get("import") === "crm") show("import");
  }, [canWrite]);
  const productRow = data?.products.find((p) => p.id === product);
  async function submit() {
    wait(true);
    fail("");
    try {
      const payload =
        modal === "new"
          ? { customer, city, qty, productId: product }
          : modal === "import"
            ? { csv }
            : { id: row!.id, version: row!.version };
      const result = await api<{ added: number; id: number; job: string }>(
        "/sales/" + (modal === "new" ? "create" : modal),
        payload,
        key.current,
      );
      notify(
        modal === "new"
          ? orderNo(result.id) + " criado"
          : modal === "import"
            ? result.added + " empresas incluídas"
            : modal === "send"
              ? "Aceito pelo Connect · " + result.job
              : "Pedido cancelado",
      );
      dialog.current?.close();
      query("");
      search("");
      to(1);
    } catch (e) {
      fail(err(e));
      if (modal === "send") notify("Envio pendente de confirmação");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>Pedidos de venda</h1>
          <p>Comercial · clientes, produtos e envio para integração</p>
        </div>
        {canWrite && (
          <div className="actions">
            <button className="btn" onClick={() => show("import")}>
              <Upload />
              Importar empresas
            </button>
            <button className="primary" onClick={() => show("new")}>
              <Plus />
              Novo pedido
            </button>
          </div>
        )}
      </div>
      {error && !modal && <p role="alert">{error}</p>}
      <section className="panel">
        <div className="filters">
          <h2>
            Pedidos <span>{data?.total}</span>
          </h2>
          <form
            className="query"
            onSubmit={(e) => {
              e.preventDefault();
              to(1);
              query(filter);
            }}
          >
            <input
              aria-label="Pesquisar pedidos"
              placeholder="Pedido, cliente ou SKU"
              maxLength={100}
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
            <button className="btn" aria-label="Buscar">
              <Search />
            </button>
          </form>
        </div>
        <div
          className="tablebox"
          tabIndex={0}
          role="region"
          aria-label="Pedidos de venda"
        >
          <table className="responsiveRows salesTable">
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Cliente</th>
                <th>Itens</th>
                <th>Total</th>
                <th>Situação</th>
                {canWrite && <th>Ações</th>}
              </tr>
            </thead>
            <tbody>
              {data?.orders.map((o) => (
                <tr key={o.id}>
                  <td data-label="Pedido">
                    <b>{orderNo(o.id)}</b>
                    <small>{date(o.createdAt)}</small>
                  </td>
                  <td data-label="Cliente">
                    {o.customer}
                    <small>{o.city}</small>
                  </td>
                  <td data-label="Itens">
                    {o.qty} × {o.sku}
                    <small>{money(o.unitCents)} por unidade</small>
                  </td>
                  <td data-label="Total">{money(o.qty * o.unitCents)}</td>
                  <td data-label="Situação">
                    <span className={"tag phase-" + o.status}>
                      {stageName[o.status]}
                    </span>
                  </td>
                  {canWrite && (
                    <td data-label="Ações">
                      <div className="actions">
                        {demo &&
                          import.meta.env.MODE !== "showcase" &&
                          o.status !== "cancelled" &&
                          (o.job ? (
                            <small>{o.job}</small>
                          ) : (
                            <button
                              className="link"
                              onClick={() => show("send", o)}
                            >
                              {o.sent ? "Reenviar" : "Enviar ao Connect"}
                            </button>
                          ))}
                        {!o.sent && o.status === "confirmed" && (
                          <button
                            className="danger"
                            onClick={() => show("cancel", o)}
                          >
                            Cancelar
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.orders.length && (
          <p className="empty">
            {data ? "Nenhum pedido encontrado." : "Carregando…"}
          </p>
        )}
        <div className="pad between">
          <button
            className="btn"
            disabled={page === 1}
            onClick={() => to(page - 1)}
          >
            Anterior
          </button>
          <small>Página {page}</small>
          <button
            className="btn"
            disabled={page * 20 >= (data?.total || 0)}
            onClick={() => to(page + 1)}
          >
            Próxima
          </button>
        </div>
      </section>
      <dialog
        ref={dialog}
        aria-label="Operação comercial"
        onClose={() => open(undefined)}
      >
        <header>
          <h2>
            {modal === "new"
              ? "Novo pedido"
              : modal === "import"
                ? "Empresas do EDY CRM"
                : modal === "send"
                  ? "Enviar ao EDY Connect"
                  : "Cancelar pedido"}
          </h2>
          <button
            aria-label="Fechar"
            onClick={() => dialog.current?.close()}
            disabled={busy}
          >
            <X />
          </button>
        </header>
        <form
          className="inner"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {modal === "new" ? (
            <>
              <label>
                Cliente cadastrado
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const c = data?.clients[Number(e.target.value)];
                    name(c?.name || "");
                    place(c?.city || "");
                  }}
                >
                  <option value="" disabled>
                    Ou preencha os dados abaixo
                  </option>
                  {data?.clients.map((c, i) => (
                    <option key={i} value={i}>
                      {c.name} · {c.city}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Nome do cliente
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={customer}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
              <label>
                Cidade
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={city}
                  onChange={(e) => place(e.target.value)}
                />
              </label>
              <label>
                Produto
                <select
                  required
                  value={product || ""}
                  onChange={(e) => choose(Number(e.target.value))}
                >
                  <option value="">Selecionar</option>
                  {data?.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} · {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Quantidade
                <input
                  type="number"
                  min={1}
                  max={10000}
                  required
                  value={qty || ""}
                  onChange={(e) => amount(Number(e.target.value))}
                />
              </label>
              <div className="between">
                <p>
                  {productRow
                    ? productRow.stock - productRow.reserved + " disponíveis"
                    : "Total"}
                </p>
                <b>{money((productRow?.cents || 0) * qty)}</b>
              </div>
            </>
          ) : modal === "import" ? (
            <>
              <p>
                CSV do CRM com nome e cidade. Até 1.000 empresas. Contatos e
                demais colunas ficam fora do cadastro.
              </p>
              <label>
                Selecionar CSV
                <input
                  type="file"
                  accept=".csv"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f && f.size <= 500000) {
                      put(await f.text());
                      fail("");
                    } else {
                      put("");
                      fail("Escolha um CSV de até 500 KB.");
                    }
                  }}
                />
              </label>
              {demo && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    put(
                      "nome,nicho,cidade,uf\nNova Horizonte,Varejo,Salvador,BA\nIlha Central,Atacado,Santos,SP",
                    )
                  }
                >
                  Usar exemplo
                </button>
              )}
              <small>{csv ? "Arquivo carregado" : "Aguardando arquivo"}</small>
            </>
          ) : (
            <p>
              {row && orderNo(row.id)} · {row?.customer}
              <br />
              {modal === "send"
                ? "O Connect local receberá número, cliente e total. Após o envio, o cancelamento local ficará bloqueado."
                : "Esta ação encerra o pedido."}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <button
            className="primary"
            disabled={busy || (modal === "import" && !csv)}
          >
            {modal === "new"
              ? "Criar pedido"
              : modal === "import"
                ? "Importar CSV"
                : modal === "send"
                  ? "Confirmar envio"
                  : "Confirmar cancelamento"}
          </button>
        </form>
      </dialog>
    </>
  );
}
