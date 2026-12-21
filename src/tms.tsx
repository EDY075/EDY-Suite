import { useState, useEffect } from "react";
import {
  date,
  orderNo,
  err,
  type Order,
  type Props,
  type Api,
} from "../shared.ts";
import { Modal, useLogistics } from "./wms.tsx";
type Row = Order & {
  sku: string;
  name: string;
  carrier: string | null;
  tracking: string | null;
  dueAt: number | null;
  deliveredAt: number | null;
  lastKind: string | null;
};
const steps: Record<string, string> = {
  picked: "A despachar",
  shipped: "Em trânsito",
  late: "Em atraso",
  delivered: "Entregues",
};
const actions = {
  ship: "Despachar",
  event: "Registrar evento",
  deliver: "Entregar",
  history: "Rastreio",
};
const labels: Record<string, string> = {
  ship: "Despacho",
  progress: "Em trânsito",
  incident: "Ocorrência",
  deliver: "Comprovante de entrega",
};
function Tracking({ api, id }: { api: Api; id: number }) {
  const [events, set] =
      useState<
        { id: number; kind: string; note: string; at: number; actor: string }[]
      >(),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    api<{ events: NonNullable<typeof events> }>("/tms/history?id=" + id)
      .then((r) => {
        if (active) set(r.events);
      })
      .catch((e) => {
        if (active) fail(err(e));
      });
    return () => {
      active = false;
    };
  }, [api, id]);
  return error ? (
    <p role="alert">{error}</p>
  ) : !events ? (
    <p>Consultando…</p>
  ) : (
    <ol className="lg-track">
      {events.map((ev) => (
        <li key={ev.id}>
          <strong>{labels[ev.kind]}</strong>
          <small>
            {date(ev.at)} · {ev.actor}
          </small>
          <p>{ev.note}</p>
        </li>
      ))}
    </ol>
  );
}
export default function Logistics({ api, tick, canWrite, notify }: Props) {
  const v = useLogistics<Row>(api, tick, "/tms/orders");
  const [modal, edit] = useState<{ op: keyof typeof actions; r: Row }>();
  const r = modal?.r;
  return (
    <>
      <div className="heading">
        <div>
          <h1>EDY Logística</h1>
          <p>Expedição, rastreio e comprovantes de entrega</p>
        </div>
        <div className="actions">{v.refresh}</div>
      </div>
      <div className="panel metrics">
        {Object.entries(steps).map(([key, name], i) => (
          <button key={key} onClick={() => v.reset(key)}>
            <span>{name}</span>
            <strong>
              {v.result?.stats[key]?.toLocaleString("pt-BR") ?? "—"}
            </strong>
            <small>
              {
                [
                  "Separação concluída",
                  "A caminho do cliente",
                  "Prazo excedido",
                  "Com comprovante",
                ][i]
              }
            </small>
          </button>
        ))}
      </div>
      <section className="panel lg-panel">
        <div className="filters">
          <h2>Expedição</h2>
          <select
            aria-label="Etapa de entrega"
            value={v.status}
            onChange={(e) => v.reset(e.target.value)}
          >
            <option value="">Todas as etapas</option>
            {Object.entries(steps).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
          {v.search}
        </div>
        {v.display(
          v.result?.items.map((row) => {
            const stage =
              row.status === "shipped" && row.dueAt && row.dueAt < Date.now()
                ? "late"
                : row.status;
            return (
              <div className="lg-row lg-route" key={row.id}>
                <div>
                  <strong>{row.customer}</strong>
                  <small>
                    {orderNo(row.id)} · {row.city}
                  </small>
                </div>
                <div>
                  {row.name}
                  <small>
                    {row.sku} · {row.qty} un.
                  </small>
                </div>
                <div>
                  {row.carrier ?? "A definir"}
                  {row.tracking && (
                    <small>
                      <button
                        className="link"
                        onClick={() => edit({ op: "history", r: row })}
                      >
                        Rastreio · {row.tracking}
                      </button>
                    </small>
                  )}
                </div>
                <div className={"lg-stage " + stage}>
                  {stage === "delivered" ? "Entregue" : steps[stage]}
                  {row.deliveredAt ? (
                    <small>{date(row.deliveredAt)}</small>
                  ) : (
                    row.dueAt && <small>Até {date(row.dueAt)}</small>
                  )}
                  {row.lastKind === "incident" && (
                    <small className="lg-alert">Ocorrência</small>
                  )}
                </div>
                <div className="actions">
                  {canWrite && row.status === "picked" && (
                    <button
                      className="btn"
                      onClick={() => edit({ op: "ship", r: row })}
                    >
                      Despachar
                    </button>
                  )}
                  {canWrite && row.status === "shipped" && (
                    <>
                      <button
                        className="link"
                        onClick={() => edit({ op: "event", r: row })}
                      >
                        Registrar evento
                      </button>
                      <button
                        className="btn"
                        onClick={() => edit({ op: "deliver", r: row })}
                      >
                        Entregar
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          }),
        )}
      </section>
      {modal && r && (
        <Modal
          title={actions[modal.op] + " · " + orderNo(r.id)}
          close={() => edit(undefined)}
          save={
            modal.op === "history"
              ? undefined
              : async (f, key) => {
                  const data = {
                    id: r.id,
                    version: r.version,
                    ...Object.fromEntries(f),
                    ...(modal.op === "ship"
                      ? { days: Number(f.get("days")) }
                      : {}),
                  };
                  await api("/tms/" + modal.op, data, key);
                  notify(
                    modal.op === "ship"
                      ? "Despacho registrado."
                      : modal.op === "event"
                        ? "Evento registrado."
                        : "Entrega concluída.",
                  );
                  edit(undefined);
                  v.reset();
                }
          }
        >
          <p>
            <strong>{r.customer}</strong> · {r.city}
            <br />
            {r.qty} un. · {r.name}
          </p>
          {r.tracking && (
            <p>
              {r.carrier} · {r.tracking}
            </p>
          )}
          {modal.op === "history" ? (
            <Tracking api={api} id={r.id} />
          ) : modal.op === "ship" ? (
            <>
              <label>
                Transportadora
                <input name="carrier" maxLength={90} required />
              </label>
              <label>
                Código de rastreio
                <input
                  name="tracking"
                  maxLength={48}
                  placeholder="EXP-10249"
                  required
                />
              </label>
              <label>
                Prazo em dias corridos
                <input
                  name="days"
                  type="number"
                  min={1}
                  max={90}
                  defaultValue={2}
                  required
                />
              </label>
              <p>
                Ao confirmar, as unidades sairão do saldo físico e da reserva.
              </p>
            </>
          ) : modal.op === "event" ? (
            <>
              <label>
                Tipo de evento
                <select name="kind">
                  <option value="progress">Atualização de rota</option>
                  <option value="incident">Ocorrência</option>
                </select>
              </label>
              <label>
                Descrição
                <textarea name="note" maxLength={320} required rows={4} />
              </label>
            </>
          ) : (
            <label>
              Comprovante de entrega
              <textarea
                placeholder="Local, recebedor e condições da entrega"
                name="proof"
                minLength={5}
                maxLength={320}
                required
                rows={4}
              />
            </label>
          )}
        </Modal>
      )}
    </>
  );
}
