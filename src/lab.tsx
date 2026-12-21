import { selectedOrder } from "./reference";
import { useEffect, useRef, useState } from "react";
import { Braces, Download, Check, Play, X, TriangleAlert } from "lucide-react";
import { type Props, date, err, orderNo, money } from "../shared.ts";
import type { LabPage, LabRow } from "../server/lab.ts";
import "./lab.css";

const tabs = {
  orders: "Pedidos",
  issues: "Divergências",
  history: "Simulações",
};
type Tab = keyof typeof tabs;
function download(text: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const el = document.createElement("a");
  el.href = url;
  el.download = name;
  el.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function sample(p: LabRow["payload"]) {
  const h = p.SC5,
    i = p.SC6[0];
  return `#Include "protheus.ch"

// EDY Lab · Exemplo local de montagem de dados
// Empresa ${p.empresa}, filial ${p.filial}, ${p.origem}
// Sem gravacao, sem chamada de rotina.
User Function EdyLab()
    Local aCab := {}
    Local aLin := {}
    Local aItens := {}

    AAdd(aCab, {"C5_CLIENTE", "${h.C5_CLIENTE}", Nil})
    AAdd(aCab, {"C5_LOJACLI", "${h.C5_LOJACLI}", Nil})

    AAdd(aLin, {"C6_ITEM", "${i.C6_ITEM}", Nil})
    AAdd(aLin, {"C6_PRODUTO", "${i.C6_PRODUTO}", Nil})
    AAdd(aLin, {"C6_QTDVEN", ${i.C6_QTDVEN}, Nil})
    AAdd(aLin, {"C6_PRCVEN", ${i.C6_PRCVEN}, Nil})
    AAdd(aItens, aLin)
Return {aCab, aItens}
`;
}
function Prepare({
  item,
  api,
  canWrite,
  notify,
  close,
}: { item: LabRow; close: () => void } & Pick<
  Props,
  "api" | "canWrite" | "notify"
>) {
  const modal = useRef<HTMLDialogElement>(null);
  const [row, setRow] = useState(item),
    [busy, wait] = useState(false),
    [dirty, mark] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    const e = modal.current!;
    e.showModal();
    return () => e.close();
  }, []);
  function leave() {
    if (!busy && (!dirty || confirm("Descartar alterações de mapeamento?")))
      close();
  }
  async function run(route: "simulate" | "map", fields?: FormData) {
    if (busy) return;
    const { id, company, branch, version, customerVersion, skuVersion } = row;
    wait(true);
    fail("");
    try {
      const updated = await api<LabRow>("/lab/" + route, {
        id,
        company,
        branch,
        version,
        customerVersion,
        skuVersion,
        ...(fields ? Object.fromEntries(fields) : {}),
      });
      setRow(updated);
      mark(false);
      notify(route === "map" ? "Mapeamento salvo." : "Simulação registrada.");
    } catch (e) {
      fail(err(e));
    } finally {
      wait(false);
    }
  }
  const original = row.snapshot || row.payload;
  const canExport = !!row.snapshot || !row.issues.length;
  const filename = original.origem + "-" + row.company + "-" + row.branch;
  return (
    <dialog
      className="lab-window"
      ref={modal}
      aria-labelledby="lab-title"
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
    >
      <header>
        <h2 id="lab-title">
          {orderNo(row.id)} · Empresa {row.company} / Filial {row.branch}
        </h2>
        <button
          title="Fechar"
          aria-label="Fechar"
          disabled={busy}
          onClick={leave}
        >
          <X />
        </button>
      </header>
      <div className="inner lab-detail">
        <div className="between">
          <h3>{row.customer}</h3>
          <strong>{money(row.payload.totalCentavos)}</strong>
        </div>
        <p>
          {row.qty} × {row.name} · {row.sku}
        </p>
        {row.receipt && (
          <div className="lab-result">
            <Check />
            <div>
              <b>{row.receipt}</b>
              <small>
                Simulação local · {row.operator} · {date(row.recordedAt!)}
              </small>
            </div>
          </div>
        )}
        <form
          key={row.customerVersion + "-" + row.skuVersion}
          onChange={() => mark(true)}
          onSubmit={(e) => {
            e.preventDefault();
            void run("map", new FormData(e.currentTarget));
          }}
        >
          <div className="lab-codes">
            {(
              [
                ["client", "Cliente", 8],
                ["store", "Loja", 8],
                ["product", "Produto", 30],
              ] as const
            ).map(([k, label, n]) => (
              <label key={k}>
                {label}
                <input
                  required
                  readOnly={!canWrite || row.status === "cancelled"}
                  disabled={busy}
                  name={k}
                  defaultValue={row[k]}
                  maxLength={n}
                  pattern={k === "product" ? "[A-Z0-9_.\\-]+" : "[A-Z0-9]+"}
                  title="Use códigos em letras maiúsculas e números."
                  onInput={(e) => {
                    e.currentTarget.value = e.currentTarget.value.toUpperCase();
                  }}
                />
              </label>
            ))}
          </div>
          <small>
            O vínculo vale para este cliente e SKU em todos os pedidos da
            empresa e filial selecionadas.
          </small>
          {canWrite && row.status !== "cancelled" && (
            <button className="btn" disabled={!dirty || busy}>
              Salvar mapeamento
            </button>
          )}
        </form>
        {row.issues.map((i) => (
          <p key={i} className="lab-alert">
            <TriangleAlert />
            {i}
          </p>
        ))}
        {dirty && <p>Salve os códigos para atualizar a prévia.</p>}
        {error && <p role="alert">{error}</p>}
        <details className="lab-json">
          <summary>
            <Braces />
            {row.snapshot ? "JSON registrado" : "Prévia JSON"}
          </summary>
          <pre>{JSON.stringify(original, null, 2)}</pre>
        </details>
        <div className="actions">
          {canWrite && !row.receipt && (
            <button
              className="primary"
              disabled={dirty || busy || !!row.issues.length}
              onClick={() => void run("simulate")}
            >
              <Play />
              Simular pedido
            </button>
          )}
          <button
            className="btn"
            disabled={!canExport || dirty || busy}
            onClick={() =>
              download(JSON.stringify(original, null, 2), filename + ".json")
            }
          >
            <Download />
            Exportar JSON
          </button>
          <button
            className="btn"
            disabled={!canExport || dirty || busy}
            onClick={() => download(sample(original), filename + ".prw")}
          >
            <Download />
            Exemplo AdvPL
          </button>
        </div>
        <small>
          Modelo didático de pedido de venda. A simulação não envia dados à
          TOTVS nem altera o estoque. Com recibo, a exportação mantém os dados
          originais.
        </small>
      </div>
    </dialog>
  );
}

export default function Lab({ api, canWrite, tick, notify }: Props) {
  const [tab, select] = useState<Tab>("orders"),
    [key, search] = useState(selectedOrder),
    [scope, setScope] = useState({
      company: "01",
      branch: "01",
      q: selectedOrder(),
    }),
    [offset, page] = useState(0);
  const [data, set] = useState<LabPage>(),
    [error, fail] = useState(""),
    [current, edit] = useState<LabRow>();
  const [reload, bump] = useState(0);
  const path =
    "/lab/list?" +
    new URLSearchParams({ ...scope, tab, offset: String(offset) });
  useEffect(() => {
    set(undefined);
  }, [path]);
  useEffect(() => {
    let active = true;
    fail("");
    api<LabPage>(path)
      .then((result) => {
        if (active) {
          if (offset && offset >= result.total) page(0);
          else set(result);
        }
      })
      .catch((e) => {
        if (active) fail(err(e));
      });
    return () => {
      active = false;
    };
  }, [api, tick, path, reload]);
  const c = data?.counts;
  return (
    <>
      <div className="heading">
        <div>
          <h1>Protheus Lab</h1>
          <a
            href="/protheus/index.html"
            target="_blank"
            rel="noopener"
            style={{ color: "var(--accent)" }}
          >
            Conferir recibo no PO UI
          </a>
          <p>Pedidos de venda · Simulação local com dados da suíte</p>
        </div>
      </div>
      <div className="panel metrics">
        <div>
          <span>Pedidos da suíte</span>
          <strong>{c?.all ?? "—"}</strong>
          <small>
            Empresa {scope.company} · Filial {scope.branch}
          </small>
        </div>
        <div>
          <span>Prontos</span>
          <strong>{c?.ready ?? "—"}</strong>
          <small>Aguardando simulação</small>
        </div>
        <div>
          <span>Divergências</span>
          <strong>{c?.issues ?? "—"}</strong>
          <small>Exigem revisão</small>
        </div>
        <div>
          <span>Recibos locais</span>
          <strong>{c?.done ?? "—"}</strong>
          <small>Inclui dados alterados</small>
        </div>
      </div>
      <section className="panel lab">
        <div className="lab-tabs">
          {(Object.keys(tabs) as Tab[]).map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                page(0);
                select(t);
              }}
            >
              {tabs[t]}
            </button>
          ))}
        </div>
        <form
          className="lab-controls"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            page(0);
            setScope({
              company: String(f.get("company")).toUpperCase(),
              branch: String(f.get("branch")).toUpperCase(),
              q: key.trim(),
            });
            bump((v) => v + 1);
          }}
        >
          <label>
            Empresa
            <input
              name="company"
              defaultValue="01"
              maxLength={8}
              required
              pattern="[a-zA-Z0-9]+"
            />
          </label>
          <label>
            Filial
            <input
              name="branch"
              defaultValue="01"
              maxLength={8}
              required
              pattern="[a-zA-Z0-9]+"
            />
          </label>
          <label>
            Pesquisar
            <input
              value={key}
              onChange={(e) => search(e.target.value)}
              maxLength={100}
              type="search"
              placeholder="Pedido, cliente, SKU ou recibo"
            />
          </label>
          <button className="btn">Aplicar</button>
        </form>
        {error ? (
          <p className="empty" role="alert">
            {error}
          </p>
        ) : !data?.items.length ? (
          <p className="empty">
            {data ? "Nenhum pedido nesta seleção." : "Consultando…"}
          </p>
        ) : (
          <>
            <div className="lab-row lab-head" aria-hidden="true">
              <span>Pedido / Cliente</span>
              <span>SKU / Código</span>
              <span>Valor</span>
              <span>Validação</span>
              <span>Ação</span>
            </div>
            {data.items.map((r) => (
              <div className="lab-row" key={r.id}>
                <div>
                  <strong>{orderNo(r.id)}</strong>
                  <small>{r.customer}</small>
                </div>
                <div>
                  {r.sku}
                  <small>{r.product || "Sem código"}</small>
                </div>
                <b>{money(r.payload.totalCentavos)}</b>
                <div className={r.issues.length ? "lab-alert" : "lab-ok"}>
                  {r.issues.length
                    ? "Revisar"
                    : r.receipt
                      ? "Simulado"
                      : "Pronto"}
                  {r.receipt && <small>{r.receipt}</small>}
                </div>
                <button
                  className="btn"
                  title={orderNo(r.id)}
                  onClick={() => edit(r)}
                >
                  {r.receipt
                    ? "Ver recibo"
                    : canWrite
                      ? "Preparar"
                      : "Consultar"}
                </button>
              </div>
            ))}
          </>
        )}
        {data && (
          <div className="lab-nav">
            <small>
              {data.total} {data.total === 1 ? "pedido" : "pedidos"}
            </small>
            <button
              className="btn"
              disabled={offset === 0}
              onClick={() => page(offset - 15)}
            >
              Anterior
            </button>
            <button
              className="btn"
              disabled={offset + 15 >= data.total}
              onClick={() => page(offset + 15)}
            >
              Próxima
            </button>
          </div>
        )}
      </section>
      {current && (
        <Prepare
          item={current}
          api={api}
          canWrite={canWrite}
          notify={notify}
          close={() => edit(undefined)}
        />
      )}
    </>
  );
}
