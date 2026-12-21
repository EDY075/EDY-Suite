import { useEffect, useRef, useState } from "react";
import {
  ClipboardCheck,
  Download,
  FileUp,
  Package,
  ReceiptText,
  Truck,
  X,
} from "lucide-react";
import { date, err, money, stageName, type Props } from "../shared.ts";
import { routeParams } from "./reference";
import type { read } from "../server/bi.ts";
import "./bi.css";
type Summary = ReturnType<typeof read>;
type Source = keyof Summary["feeds"];
const noteStatus = {
  pending: "Pendente",
  divergent: "Divergente",
  escalated: "Em revisão",
  checked: "Conferida",
};
const stages = Object.keys(stageName) as (keyof typeof stageName)[];
const sourceName = { enterprise: "Enterprise", helpdesk: "Help Desk" };
function example(source: Source) {
  if (source === "enterprise")
    return "Pedido;Cliente;Data;Vencimento;Total (R$);Saldo (R$);Situação\nPV-011;Horizonte;15/04;20/04;1500;300;faturada\nPV-012;Aurora;16/04;21/04;269;0;aberta";
  return JSON.stringify({
    schemaVersion: 1,
    source: "edy-helpdesk",
    generatedAt: new Date().toISOString(),
    dataset: "Tickets",
    recordCount: 3,
    records: ["New", "Assigned", "Closed"].map((status, i) => ({
      ticketCode: "HD-" + (i + 1),
      status,
      priority: i === 0 ? "Critical" : "Medium",
      categoryCode: "APP",
      departmentCode: "LOG",
    })),
  });
}
export function exportCsv(s: Summary) {
  const t = s.totals;
  const rows: (number | string)[][] = [
    ["Grupo", "Indicador", "Quantidade", "Valor em centavos"],
    ["Período", "Início " + new Date(s.start).toISOString()],
    ["Período", "Fim " + new Date(s.now).toISOString()],
    ["Pedidos", "Bruto sem cancelamentos", t.orders, s.physical.grossCents],
    [
      "Pedidos",
      "Devoluções físicas em unidades",
      s.physical.returnedUnits,
      s.physical.returnedCents,
    ],
    ["Pedidos", "Líquido físico", "", s.physical.netCents],
    ...(s.journeys
      ? [
          ["Percursos", "Chamados abertos", s.journeys.openTickets, ""],
          [
            "Percursos",
            "Chamados resolvidos",
            s.journeys.tickets - s.journeys.openTickets,
            "",
          ],
          ["Percursos", "A receber", "", s.journeys.dueCents],
          ["Percursos", "Recebido", s.journeys.settled, s.journeys.paidCents],
        ]
      : []),
    ...s.timeline.map((b) => [
      "Até",
      new Date(b.end).toISOString(),
      b.count,
      b.cents,
    ]),
    ...s.stages.map((b) => ["Pedidos", stageName[b.status], b.count, b.cents]),
    ["Estoque atual", "Físico", t.stock],
    ["Estoque atual", "Reservado", t.reserved],
    ...s.fiscal.map((b) => ["Fiscal", noteStatus[b.status], b.count]),
  ];
  const { enterprise, helpdesk } = s.feeds;
  if (enterprise)
    rows.push(
      ["Enterprise", new Date(enterprise.at).toISOString(), enterprise.total],
      ["Enterprise", "Faturado", "", enterprise.cents],
      ["Enterprise", "A receber", "", enterprise.dueCents],
      ["Enterprise", "Vendas abertas", enterprise.open],
    );
  if (helpdesk)
    rows.push(
      ["Help Desk", new Date(helpdesk.at).toISOString(), helpdesk.total],
      ["Help Desk", "Em aberto", helpdesk.open],
      ["Help Desk", "Críticos em aberto", helpdesk.critical],
    );
  const blob = new Blob(
    [
      "\uFEFF",
      rows
        .map((r) => [...r, ...Array(4 - r.length).fill("")].join(";"))
        .join("\r\n"),
    ],
    { type: "text/csv;charset=utf-8" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "EDY-Intelligence-" + s.days + "d.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}
function Meter({ value, total }: { value: number; total: number }) {
  return (
    <svg
      className="bi-meter"
      aria-hidden="true"
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
    >
      <rect width="100" height="4" fill="var(--grid)" />
      <rect
        width={(100 * value) / (total || 1)}
        height="4"
        fill="currentColor"
      />
    </svg>
  );
}
function Trend({ data }: { data: Summary }) {
  const [mode, set] = useState<"count" | "cents">("cents");
  const [focus, choose] = useState(data.timeline.length - 1);
  const selected = data.timeline[focus];
  const peak = Math.max(1, ...data.timeline.map((b) => b[mode]));
  const format = new Intl.DateTimeFormat(
    "pt-BR",
    data.days === 1
      ? { hour: "2-digit", minute: "2-digit" }
      : { day: "2-digit", month: "2-digit" },
  );
  const stride = data.timeline[0].end - data.start;
  return (
    <section className="panel pad bi-trend">
      <div className="between">
        <h2>Entrada de pedidos</h2>
        <div className="bi-switch">
          <button aria-pressed={mode === "cents"} onClick={() => set("cents")}>
            Valor
          </button>
          <button aria-pressed={mode === "count"} onClick={() => set("count")}>
            Volume
          </button>
        </div>
      </div>
      <p aria-live="polite">
        {date(selected.end - stride)} – {date(selected.end)} ·{" "}
        <b>{money(selected.cents)}</b> · {selected.count}{" "}
        {selected.count === 1 ? "pedido" : "pedidos"}
      </p>
      <div className="bi-bars">
        {data.timeline.map((b, i) => {
          const height = (100 * b[mode]) / peak;
          const label =
            "Até " +
            date(b.end) +
            " · " +
            money(b.cents) +
            " · " +
            b.count +
            " pedidos";
          return (
            <button
              key={i}
              aria-label={format.format(b.end) + " · " + label}
              title={label}
              aria-pressed={focus === i}
              onClick={() => choose(i)}
            >
              <svg
                viewBox="0 0 40 104"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <rect
                  x="6"
                  y={102 - height}
                  rx="2"
                  width="28"
                  height={height || 1}
                  fill="currentColor"
                />
              </svg>
              <span>{format.format(b.end)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
function Imports({
  source,
  feeds,
  api,
  demo,
  notify,
  close,
}: { source: Source; feeds: Summary["feeds"]; close: () => void } & Pick<
  Props,
  "api" | "demo" | "notify"
>) {
  const modal = useRef<HTMLDialogElement>(null);
  const [chosen, select] = useState(source);
  const [file, load] = useState<File | "example">();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const label =
    chosen === "enterprise"
      ? "Relatório de vendas em CSV"
      : "Exportação de Tickets v1 em JSON";
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  async function submit() {
    if (!file || busy) return;
    wait(true);
    fail("");
    try {
      if (file !== "example" && file.size > 450000)
        throw new Error("O arquivo excede 450 kB.");
      const content = file === "example" ? example(chosen) : await file.text();
      const result = await api<{ total: number }>("/bi/import", {
        source: chosen,
        version: feeds[chosen]?.version ?? 0,
        content,
      });
      notify(
        sourceName[chosen] + " atualizado com " + result.total + " registros.",
      );
      close();
    } catch (e) {
      fail(err(e));
      wait(false);
    }
  }
  return (
    <dialog
      className="bi-dialog"
      aria-labelledby="bi-upload"
      ref={modal}
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <header>
        <h2 id="bi-upload">Importar dados</h2>
        <button aria-label="Fechar" disabled={busy} onClick={close}>
          <X />
        </button>
      </header>
      <div className="inner">
        <div className="bi-switch">
          {(["enterprise", "helpdesk"] as const).map((s) => (
            <button
              key={s}
              aria-pressed={chosen === s}
              disabled={busy}
              onClick={() => {
                select(s);
                load(undefined);
                fail("");
              }}
            >
              {sourceName[s]}
            </button>
          ))}
        </div>
        <label>
          {label}
          <input
            type="file"
            key={chosen}
            disabled={busy}
            accept={chosen === "enterprise" ? ".csv" : ".json"}
            onChange={(e) => {
              load(e.target.files?.[0]);
              fail("");
            }}
          />
        </label>
        <p>
          Até 450 kB em UTF-8. O novo resumo substitui o anterior desta fonte.
          Apenas os totais ficam salvos.
        </p>
        {file === "example" && (
          <small>Exemplo selecionado · {sourceName[chosen]}</small>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          {demo && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                load("example");
                const input = modal.current?.querySelector("input");
                if (input) input.value = "";
                fail("");
              }}
            >
              Usar exemplo
            </button>
          )}
          <button className="primary" disabled={!file || busy} onClick={submit}>
            {busy ? "Importando…" : "Importar resumo"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default function Intelligence({
  api,
  actor,
  canWrite,
  demo,
  notify,
  tick,
  navigate,
}: Props) {
  const [days, setDays] = useState(7),
    [retry, refresh] = useState(0);
  const [data, show] = useState<Summary>();
  const [error, fail] = useState(""),
    [busy, wait] = useState(true);
  const [source, open] = useState<{
    source: Source;
    feeds: Summary["feeds"];
  }>();
  const [step, select] = useState<keyof typeof stageName>("confirmed");
  const edit = actor.role === "admin" && canWrite;
  const requestedImport = useRef(routeParams().get("import"));
  useEffect(() => {
    const key = requestedImport.current;
    if (edit && data && (key === "enterprise" || key === "helpdesk")) {
      requestedImport.current = null;
      open({ source: key, feeds: data.feeds });
    }
  }, [edit, data]);
  useEffect(() => {
    let current = true;
    fail("");
    wait(true);
    api<Summary>("/bi/summary?days=" + days)
      .then((v) => {
        if (current) show(v);
      })
      .catch((e) => {
        if (current) fail(err(e));
      })
      .finally(() => {
        if (current) wait(false);
      });
    return () => {
      current = false;
    };
  }, [api, tick, days, retry]);
  const t = data?.totals;
  const selected = data?.stages.find((row) => row.status === step);
  const fmt = new Intl.NumberFormat("pt-BR");
  return (
    <>
      <div className="heading">
        <div>
          <h1>Intelligence</h1>
          <p>
            Indicadores da operação ·{" "}
            {data ? "atualizados em " + date(data.now) : "consolidando dados"}
          </p>
        </div>
        <div className="actions">
          <select
            aria-label="Período de análise"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value="1">Últimas 24 horas</option>
            <option value="7">Últimos 7 dias</option>
            <option value="30">Últimos 30 dias</option>
          </select>
          {edit && (
            <button
              className="btn"
              disabled={busy || !data || !!error}
              onClick={() =>
                data && open({ source: "enterprise", feeds: data.feeds })
              }
            >
              <FileUp />
              Importar dados
            </button>
          )}
          <button
            className="primary"
            disabled={busy || !data || !!error}
            onClick={() => data && exportCsv(data)}
          >
            <Download />
            Exportar CSV
          </button>
        </div>
      </div>
      {error ? (
        <div className="panel pad between">
          <p role="alert">{error}</p>
          <button className="btn" onClick={() => refresh((i) => i + 1)}>
            Tentar novamente
          </button>
        </div>
      ) : !data || !t || days !== data.days ? (
        <p role="status">Atualizando indicadores…</p>
      ) : (
        <>
          <div className="panel metrics bi-metrics">
            <button onClick={() => navigate("sales")}>
              <span>
                <ReceiptText />
                Pedidos válidos
              </span>
              <strong>{fmt.format(t.orders)}</strong>
              <small>Sem cancelamentos</small>
            </button>
            <button onClick={() => navigate("wms")}>
              <span>
                <Package />
                Saldo disponível
              </span>
              <strong>{fmt.format(t.stock - t.reserved)}</strong>
              <small>{fmt.format(t.reserved)} un. reservadas agora</small>
            </button>
            <button onClick={() => navigate("tms")}>
              <span>
                <Truck />
                Em trânsito
              </span>
              <strong>{fmt.format(t.shipped)}</strong>
              <small>
                {fmt.format(t.delivered)}{" "}
                {t.delivered === 1 ? "pedido entregue" : "pedidos entregues"}
              </small>
            </button>
            <button onClick={() => navigate("fiscal")}>
              <span>
                <ClipboardCheck />
                Notas a conferir
              </span>
              <strong>{fmt.format(t.unchecked)}</strong>
              <small>{t.notes} notas registradas</small>
            </button>
          </div>
          <section
            className="panel pad bi-physical"
            aria-label="Valores dos pedidos"
          >
            <dl>
              <div>
                <dt>Valor bruto</dt>
                <dd>{money(data.physical.grossCents)}</dd>
              </div>
              <div>
                <dt>
                  Valor devolvido · {fmt.format(data.physical.returnedUnits)}{" "}
                  un.
                </dt>
                <dd>{money(data.physical.returnedCents)}</dd>
              </div>
              <div>
                <dt>Líquido físico</dt>
                <dd>{money(data.physical.netCents)}</dd>
              </div>
            </dl>
            <div className="between">
              <p>
                O líquido desconta as devoluções dos pedidos criados no período.
                O retorno físico não confirma estorno financeiro.
              </p>
              <button className="link" onClick={() => navigate("batches")}>
                Ver pedidos agrupados
              </button>
            </div>
          </section>
          {data.journeys && (
            <section
              className="panel pad bi-physical"
              aria-label="Percursos do ecossistema"
            >
              <h2>Percursos do ecossistema</h2>
              <dl>
                <div>
                  <dt>Chamados resolvidos</dt>
                  <dd>
                    {data.journeys.tickets - data.journeys.openTickets} de{" "}
                    {data.journeys.tickets}
                  </dd>
                </div>
                <div>
                  <dt>A receber</dt>
                  <dd>{money(data.journeys.dueCents)}</dd>
                </div>
                <div>
                  <dt>Recebido</dt>
                  <dd>{money(data.journeys.paidCents)}</dd>
                </div>
              </dl>
              <div className="between">
                <p>
                  Os pedidos do percurso já entram no valor bruto do período. O
                  saldo a receber começa na autorização da nota.
                </p>
                {actor.role === "admin" && (
                  <button className="link" onClick={() => navigate("scenario")}>
                    Ver percursos
                  </button>
                )}
              </div>
            </section>
          )}
          <div className="bi-grid">
            <Trend key={days} data={data} />
            <section className="panel pad bi-stages">
              <h2>Etapa atual</h2>
              <p aria-live="polite">
                {stageName[step]} · <b>{money(selected?.cents ?? 0)}</b>
              </p>
              {stages.map((s) => {
                const n = data.stages.find((r) => r.status === s)?.count ?? 0;
                const cancelled =
                  data.stages.find((r) => r.status === "cancelled")?.count ?? 0;
                return (
                  <button
                    key={s}
                    onClick={() => select(s)}
                    aria-pressed={step === s}
                  >
                    <span>{stageName[s]}</span>
                    <Meter value={n} total={t.orders + cancelled} />
                    <b>{n}</b>
                  </button>
                );
              })}
            </section>
            <section className="panel pad bi-stock">
              <div className="between">
                <h2>Ocupação do estoque</h2>
                <button className="link" onClick={() => navigate("wms")}>
                  Ver estoque
                </button>
              </div>
              <small>
                Maior proporção de reservas · reservado / físico agora
              </small>
              {data.products.map((p) => (
                <div className="bi-product" key={p.sku}>
                  <span>{p.name}</span>
                  <Meter value={p.reserved} total={p.stock} />
                  <span>
                    {p.reserved} / {p.stock}
                  </span>
                </div>
              ))}
              {!data.products.length && <p>Sem estoque físico.</p>}
            </section>
            <section className="panel pad bi-notes">
              <div className="between">
                <h2>Conferência de notas</h2>
                <button className="link" onClick={() => navigate("fiscal")}>
                  Ver notas
                </button>
              </div>
              <small>Documentos registrados no período</small>
              {(Object.keys(noteStatus) as (keyof typeof noteStatus)[]).map(
                (status) => {
                  const n =
                    data.fiscal.find((r) => r.status === status)?.count ?? 0;
                  return (
                    <div className="bi-note" key={status}>
                      <span>{noteStatus[status]}</span>
                      <Meter value={n} total={t.notes} />
                      <b>{n}</b>
                    </div>
                  );
                },
              )}
            </section>
          </div>
          <p className="bi-caption">
            O período considera a criação dos pedidos e o registro das notas. A
            série de pedidos mostra o valor bruto sem cancelamentos.
          </p>
          <section className="panel pad bi-external">
            <h2>Últimas importações</h2>
            <p>
              Totais dos arquivos completos, separados da operação local e do
              período selecionado.
            </p>
            {(["enterprise", "helpdesk"] as const).map((key) => {
              const feed = data.feeds[key];
              return (
                <div key={key} className="bi-feed">
                  <div>
                    <h3>{sourceName[key]}</h3>
                    <small>
                      {feed
                        ? date(feed.at) + " · versão " + feed.version
                        : "Sem arquivo importado"}
                    </small>
                  </div>
                  {feed && (
                    <>
                      <span>
                        {feed.total}
                        <small>
                          {key === "enterprise" ? "Vendas" : "Chamados"}
                        </small>
                      </span>
                      <span>
                        {key === "enterprise" ? money(feed.cents) : feed.open}
                        <small>
                          {key === "enterprise" ? "Faturado" : "Em aberto"}
                        </small>
                      </span>
                      <span>
                        {key === "enterprise"
                          ? money(feed.dueCents)
                          : feed.critical}
                        <small>
                          {key === "enterprise"
                            ? "A receber"
                            : "Críticos em aberto"}
                        </small>
                      </span>
                    </>
                  )}
                  {edit && (
                    <button
                      className="btn"
                      onClick={() => open({ source: key, feeds: data.feeds })}
                    >
                      Importar {key === "enterprise" ? "vendas" : "chamados"}
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}
      {source && (
        <Imports
          {...source}
          api={api}
          demo={demo}
          notify={notify}
          close={() => open(undefined)}
        />
      )}
    </>
  );
}
