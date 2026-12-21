import { useEffect, useRef, useState, useCallback } from "react";
import { date, type Api, type Area } from "../shared.ts";
import "./copilot.css";

type Link = {
  area: Area;
  label: string;
  id?: number;
  run?: number;
  source?: string;
  days?: number;
};
export type Guidance = {
  answer: string;
  evidence?: { heading: string; items: string[]; note?: string };
  show?: boolean;
  links: Link[];
  choices?: string[];
  proposal?: { id: string; label: string };
};
export function GuidanceBody({ guide }: { guide: Guidance }) {
  const facts = guide.evidence;
  if (facts)
    return (
      <div className="fact">
        <strong>{facts.heading}</strong>
        <ol style={{ paddingInlineStart: "1.3rem", listStyleType: "decimal" }}>
          {facts.items.map((text, i) => (
            <li
              key={i}
              style={{ marginBlock: ".6rem", overflowWrap: "anywhere" }}
            >
              {text}
            </li>
          ))}
        </ol>
        {facts.note && <small>{facts.note}</small>}
      </div>
    );
  const source = guide.answer.match(/ Fonte · docs\/[a-z0-9-]+\.md$/);
  return (
    <div className="fact">
      {source ? (
        <>
          {guide.answer.slice(0, source.index)}
          <p>
            <small>{source[0].trim()}</small>
          </p>
        </>
      ) : (
        guide.answer
      )}
    </div>
  );
}
const names = {
  queued: "Em andamento",
  done: "Concluída",
  review: "Revisão necessária",
  cancelled: "Interrompida",
  error: "Falha",
};
type Job = {
  id: string;
  label: string;
  updated: number;
  state: keyof typeof names;
  message: string;
  link: Link;
};
export function useJobs(
  api: Api,
  actor: string | undefined,
  visible: boolean,
  notify: (m: string) => void,
) {
  const [list, set] = useState<Job[]>([]);
  const [problem, fail] = useState("");
  const previous = useRef<Job[]>([]);
  const request = useRef(0);
  const update = useCallback(
    (value: Job[]) => {
      const result = value.find(
        (j) =>
          j.state !== "queued" &&
          previous.current.some((i) => i.id === j.id && i.state === "queued"),
      );
      previous.current = value;
      set(value);
      fail("");
      if (result) notify(names[result.state] + " · " + result.label);
    },
    [notify],
  );
  const count = list.filter((j) => j.state === "queued").length;
  useEffect(() => {
    if (!actor) return;
    let active = true,
      timer: number;
    async function fetchJobs() {
      const token = ++request.current;
      try {
        const next = await api<Job[]>("/hub/jobs");
        if (active && request.current === token) update(next);
      } catch {
        if (active && request.current === token)
          fail("Não foi possível atualizar o histórico.");
      } finally {
        if (active && count) timer = window.setTimeout(fetchJobs, 1200);
      }
    }
    void fetchJobs();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [actor, visible, count, api, update]);
  async function command(id: string, stop = false) {
    const jobs = await api<Job[]>(stop ? "/hub/stop" : "/hub/confirm", { id });
    ++request.current;
    update(jobs);
  }
  return { list, count, problem, command };
}
export type Queue = ReturnType<typeof useJobs>;
export function History({
  queue,
  open,
  stop,
  busy,
}: {
  queue: Queue;
  open: (l: Link) => void;
  stop: (id: string) => void;
  busy: boolean;
}) {
  return (
    <section className="worker" aria-label="Execuções do assistente">
      {!queue.list.length && !queue.problem && (
        <p>
          Nenhuma execução ainda. Ao confirmar uma ação, você pode fechar o
          assistente e continuar trabalhando.
        </p>
      )}
      {queue.problem && <p role="alert">{queue.problem}</p>}
      {queue.list.map((j) => (
        <article key={j.id}>
          <div className="between">
            <strong data-state={j.state}>{names[j.state]}</strong>
            <small>{date(j.updated)}</small>
          </div>
          <h3>{j.label}</h3>
          <p>
            {j.message ||
              (j.state === "queued"
                ? "Na fila. Você pode continuar trabalhando."
                : "")}
          </p>
          <div className="actions">
            <button className="link" onClick={() => open(j.link)}>
              {j.link.label}
            </button>
            {j.state === "queued" && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => stop(j.id)}
              >
                Interromper
              </button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
