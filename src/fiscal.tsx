import { routeParams, selectedOrder } from "./reference";
import { useEffect, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { type Props, err, date, orderNo, money } from "../shared.ts";
import "./fiscal.css";

const labels = {
  pending: "A conferir",
  divergent: "Divergente",
  escalated: "Em revisão",
  checked: "Conferida",
};
type Status = keyof typeof labels;
type Note = {
  number: string;
  series: string;
  issuer: string;
  issued: string;
  cents: number;
  orderId: number | null;
};
type Item = Note & { id: number; status: Status; version: number };
type Preview = Note & {
  accessKey: string;
  taxId: string;
  lines: { sku: string; qty: number; unitCents: number; cents: number }[];
  issues: string[];
};
type Detail = Item &
  Preview & {
    events: {
      version: number;
      name: string;
      at: number;
      status: Status;
      reason: string;
      orderId: number | null;
    }[];
  };
type List = {
  items: Item[];
  total: number;
  totals: {
    allCount: number;
    pending: number;
    alerts: number;
    checked: number;
  };
};
const day = (d: string) => d.split("-").reverse().join("/");
const order = (n: number | null) => (n ? orderNo(n) : "Sem pedido");
function parseOrder(value: string) {
  const raw = value.trim().replace(/^pv-/i, "");
  if (!value.trim()) return null;
  if (!/^\d{1,12}$/.test(raw) || Number(raw) < 1)
    throw Error("Informe o número do pedido, por exemplo PV-00001.");
  return Number(raw);
}

function Summary({ note: n }: { note: Preview }) {
  return (
    <section className="fiscal-summary">
      <div className="between">
        <strong>
          NF-e {n.number} · Série {n.series}
        </strong>
        <strong>{money(n.cents)}</strong>
      </div>
      <div>
        {n.issuer} · CNPJ {n.taxId}
        <br />
        {day(n.issued)} · {order(n.orderId)}
      </div>
      <small>
        Chave de acesso
        <br />
        {n.accessKey}
      </small>
      <div className="tablebox">
        <table className="responsiveRows" aria-label="Itens da nota">
          <thead>
            <tr>
              <th>Produto</th>
              <th>Qtd.</th>
              <th>Preço unitário</th>
              <th>Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {n.lines.map((line, i) => (
              <tr key={i}>
                <td data-label="Produto">{line.sku}</td>
                <td data-label="Quantidade">{line.qty}</td>
                <td data-label="Preço unitário">{money(line.unitCents)}</td>
                <td data-label="Subtotal">{money(line.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {n.issues.length ? (
        <div className="fiscal-alert">
          <b>Revisão necessária</b>
          <ul>
            {n.issues.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="fiscal-ok">
          {n.orderId
            ? "Quantidade, preço, produto e total coincidem com o pedido."
            : "A soma dos itens confere. Nenhum pedido vinculado."}
        </div>
      )}
    </section>
  );
}

export default function Fiscal({ api, canWrite, tick, notify, demo }: Props) {
  const [q, setQ] = useState(selectedOrder),
    [status, setStatus] = useState(""),
    [offset, setOffset] = useState(0);
  const [list, setList] = useState<List>(),
    [failure, setFailure] = useState("");
  const [open, setOpen] = useState(
      canWrite && routeParams().get("import") === "xml",
    ),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState("");
  const [file, setFile] = useState<File>(),
    [pv, setPv] = useState(""),
    [reason, setReason] = useState("");
  const [preview, setPreview] = useState<Preview>(),
    [note, setNote] = useState<Detail>();
  const [loadingDetail, setLoadingDetail] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    const params = new URLSearchParams({ offset: String(offset), q });
    if (status) params.set("status", status);
    const timer = setTimeout(
      () => {
        api<List>("/fiscal/list?" + params)
          .then((data) => {
            if (!live) return;
            setFailure("");
            if (data.total <= offset && offset) setOffset(0);
            else setList(data);
          })
          .catch((e) => {
            if (live) setFailure(err(e));
          });
      },
      q ? 180 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, tick, q, status, offset]);
  useEffect(() => {
    const d = modal.current;
    if (open) d?.showModal();
    return () => d?.close();
  }, [open]);
  function reset() {
    setLoadingDetail(false);
    setProblem("");
    setPv(selectedOrder());
    setFile(undefined);
    setPreview(undefined);
    setNote(undefined);
    setReason("");
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      await work();
    } catch (e) {
      setProblem(err(e));
    } finally {
      setBusy(false);
    }
  }
  function show(n: Detail) {
    setLoadingDetail(false);
    setNote(n);
    setPv(n.orderId ? orderNo(n.orderId) : "");
    setReason("");
    setPreview(undefined);
    setFile(undefined);
  }
  function load(id: number) {
    reset();
    setOpen(true);
    setLoadingDetail(true);
    void run(async () => show(await api<Detail>("/fiscal/detail?id=" + id)));
  }
  function choose(f?: File) {
    setPreview(undefined);
    setProblem("");
    setFile(undefined);
    if (!f) return;
    if (f.size > 262144 || !f.size) {
      setProblem("Escolha um XML de até 256 KiB com conteúdo.");
      return;
    }
    setFile(f);
  }
  async function example() {
    const res = await fetch("/exemplo-nfe.xml");
    if (!res.ok) throw Error("Não foi possível carregar o exemplo.");
    if (picker.current) picker.current.value = "";
    choose(new File([await res.blob()], "exemplo-nfe.xml"));
    setPv(orderNo(1));
  }
  async function submit() {
    if (!file) throw Error("Selecione o XML da nota.");
    let xml: string;
    try {
      xml = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
    } catch {
      throw Error(
        "Não foi possível ler o XML. Confira se o arquivo usa UTF-8.",
      );
    }
    const body = { xml, orderId: parseOrder(pv) };
    if (!preview) {
      setPreview(await api<Preview>("/fiscal/preview", body));
      return;
    }
    show(await api<Detail>("/fiscal/import", body));
    setQ("");
    setStatus("");
    setOffset(0);
    notify("Nota registrada.");
  }
  function review(action: "link" | "escalate" | "check") {
    if (!note) return;
    void run(async () => {
      const orderId = action === "link" ? parseOrder(pv) : undefined;
      if (orderId === null) throw Error("Informe o pedido a vincular.");
      show(
        await api<Detail>("/fiscal/review", {
          id: note.id,
          version: note.version,
          action,
          orderId,
          reason,
        }),
      );
      notify(
        action === "link"
          ? "Vínculo atualizado."
          : action === "check"
            ? "Conferência registrada."
            : "Nota encaminhada para revisão.",
      );
    });
  }
  const t = list?.totals;
  const changed = note && pv !== (note.orderId ? orderNo(note.orderId) : "");
  const orderInput = (
    <label>
      Pedido {note ? "" : "(opcional)"}
      <input
        placeholder="PV-00001"
        disabled={busy}
        value={pv}
        maxLength={15}
        onChange={(e) => {
          setPv(e.target.value);
          setPreview(undefined);
          setProblem("");
        }}
      />
    </label>
  );
  return (
    <>
      <div className="heading">
        <div>
          <h1>Conferência fiscal</h1>
          <p>Compare os itens e valores da NF-e com o pedido de venda.</p>
        </div>
        {canWrite && (
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                reset();
                setOpen(true);
              }}
            >
              <Upload size={16} />
              Importar XML
            </button>
          </div>
        )}
      </div>
      <div className="metrics">
        <div>
          <span>Documentos</span>
          <strong>{t?.allCount ?? "–"}</strong>
          <small>Notas registradas</small>
        </div>
        <div>
          <span>A conferir</span>
          <strong>{t?.pending ?? "–"}</strong>
          <small>Aguardam conferência</small>
        </div>
        <div>
          <span>Com ressalva</span>
          <strong>{t?.alerts ?? "–"}</strong>
          <small>Divergentes ou em revisão</small>
        </div>
        <div>
          <span>Conferidas</span>
          <strong>{t?.checked ?? "–"}</strong>
          <small>Conferência encerrada</small>
        </div>
      </div>
      <section className="panel fiscal-log">
        <div className="filters">
          <input
            type="search"
            aria-label="Pesquisar notas"
            placeholder="Nota, chave, emitente ou pedido"
            maxLength={100}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
          />
          <select
            aria-label="Situação da nota"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">Todas as situações</option>
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        {failure ? (
          <div className="empty" role="alert">
            {failure}
          </div>
        ) : !list ? (
          <div className="empty">Buscando notas…</div>
        ) : !list.total ? (
          <div className="empty">Nenhuma nota encontrada.</div>
        ) : (
          <>
            <div className="tablebox">
              <table className="responsiveRows" aria-label="Notas fiscais">
                <thead>
                  <tr>
                    <th>NF-e / Série</th>
                    <th>Emitente</th>
                    <th>Emissão</th>
                    <th>Pedido</th>
                    <th>Valor</th>
                    <th>Situação</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((n) => (
                    <tr key={n.id}>
                      <td data-label="NF-e / Série">
                        <button className="link" onClick={() => load(n.id)}>
                          {n.number} / {n.series}
                        </button>
                      </td>
                      <td data-label="Emitente">{n.issuer}</td>
                      <td data-label="Emissão">{day(n.issued)}</td>
                      <td data-label="Pedido">{order(n.orderId)}</td>
                      <td data-label="Valor">{money(n.cents)}</td>
                      <td data-label="Situação">
                        <span className={"tag fiscal-" + n.status}>
                          {labels[n.status]}
                        </span>
                      </td>
                      <td data-label="Ações">
                        <button
                          className="btn"
                          onClick={() => load(n.id)}
                          aria-label={"Abrir nota " + n.number}
                        >
                          Abrir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pad between">
              <small>
                {offset + 1}–{offset + list.items.length} de {list.total}
              </small>
              {list.total > 15 && (
                <div className="actions">
                  <button
                    className="btn"
                    disabled={!offset}
                    aria-label="Notas anteriores"
                    onClick={() => setOffset(offset - 15)}
                  >
                    Notas anteriores
                  </button>
                  <button
                    className="btn"
                    aria-label="Próximas notas"
                    disabled={offset + 15 >= list.total}
                    onClick={() => setOffset(offset + 15)}
                  >
                    Próximas notas
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
      <p className="fiscal-foot">
        Conferência interna. Sem validação tributária, verificação da assinatura
        ou consulta à SEFAZ.
      </p>
      {open && (
        <dialog
          className="fiscal-dialog"
          ref={modal}
          aria-labelledby="fiscal-title"
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) setOpen(false);
          }}
        >
          <header>
            <h2 id="fiscal-title">
              {note
                ? labels[note.status]
                : loadingDetail
                  ? "Detalhes da nota"
                  : "Importar XML"}
            </h2>
            <button
              className="btn"
              disabled={busy}
              aria-label="Fechar"
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </button>
          </header>
          <div className="inner">
            {note ? (
              <>
                <Summary note={note} />
                {canWrite && note.status !== "checked" && (
                  <>
                    <div className="actions fiscal-link">
                      {orderInput}
                      <button
                        className="btn"
                        disabled={busy || !pv.trim()}
                        onClick={() => review("link")}
                      >
                        {changed || !note.orderId
                          ? "Vincular pedido"
                          : "Reavaliar pedido"}
                      </button>
                    </div>
                    <label>
                      Justificativa
                      <textarea
                        rows={2}
                        value={reason}
                        disabled={busy}
                        maxLength={500}
                        placeholder="Obrigatória para revisão ou conferência sem pedido."
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                    {changed && (
                      <small>
                        Vincule o pedido informado ou restaure o valor anterior
                        para continuar.
                      </small>
                    )}
                    <div className="actions">
                      <button
                        className="btn"
                        disabled={
                          busy || changed || note.status === "escalated"
                        }
                        onClick={() => review("escalate")}
                      >
                        Encaminhar para revisão
                      </button>
                      <button
                        className="primary"
                        disabled={busy || changed || !!note.issues.length}
                        onClick={() => review("check")}
                      >
                        Marcar como conferida
                      </button>
                    </div>
                  </>
                )}
                <section>
                  <h3>Histórico</h3>
                  {note.events.map((e) => (
                    <div key={e.version} className="fiscal-event">
                      <b>
                        {labels[e.status]} · {order(e.orderId)}
                      </b>
                      <small>
                        {e.name} · {date(e.at)}
                      </small>
                      {e.reason}
                    </div>
                  ))}
                </section>
              </>
            ) : (
              !loadingDetail &&
              canWrite && (
                <>
                  <label>
                    XML de NF-e · UTF-8, até 256 KiB
                    <input
                      type="file"
                      ref={picker}
                      accept=".xml,application/xml,text/xml"
                      disabled={busy}
                      onChange={(e) => choose(e.target.files?.[0])}
                    />
                  </label>
                  {demo && (
                    <div className="actions">
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() => void run(example)}
                      >
                        Usar exemplo
                      </button>
                      <a href="/exemplo-nfe.xml" download className="link">
                        Baixar XML
                      </a>
                    </div>
                  )}
                  {file && <small>Arquivo selecionado · {file.name}</small>}
                  {orderInput}
                  {preview && <Summary note={preview} />}
                  <div className="actions">
                    <button
                      disabled={busy || !file}
                      className="primary"
                      onClick={() => void run(submit)}
                    >
                      {preview ? "Registrar nota" : "Analisar XML"}
                    </button>
                  </div>
                </>
              )
            )}
            {busy && <small role="status">Processando…</small>}
            {problem && (
              <div className="fiscal-error" role="alert">
                {problem}
              </div>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
