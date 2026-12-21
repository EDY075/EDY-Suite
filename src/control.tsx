import { useState, useEffect } from "react";
import { date, err, type Api } from "../shared";
import type { Control } from "../server/control";
import { downloadJson } from "./exchange";
const states: Record<string, string> = {
  error: "Falhas",
  review: "Para revisão",
  done: "Concluídas",
  queued: "Na fila",
  cancelled: "Canceladas",
};
export function ControlCenter({
  api,
  tick,
  security,
}: {
  api: Api;
  tick: number;
  security: boolean;
}) {
  const [data, set] = useState<Control>(),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await api<Control>("/ops/control");
        if (active) {
          set(result);
          fail("");
        }
      } catch (e) {
        if (active) fail(err(e));
      }
    };
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, tick]);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Lendo indicadores…</p>;
  const { runtime: r } = data;
  const fields = security
    ? [
        [
          "Sessões web ativas",
          r.sessions
            ? r.sessions.count + " em " + r.sessions.accounts + " contas"
            : "Sem login nesta simulação",
        ],
        [
          "Autenticação em dois fatores",
          r.mfa === null
            ? "Fora da demonstração"
            : r.mfa
              ? "Exigida"
              : "Conforme cadastro",
        ],
        ["Identidade corporativa", r.oidc ? "Configurada" : "Não configurada"],
        ["Recusas vinculadas à empresa · 24 h", data.failedAuth],
        ["Compras aprovadas", data.approvals],
        [
          "Autor também aprovou na gestão",
          data.compliance + (r.mfa === null ? " · simulação de papéis" : ""),
        ],
        [
          "Última cópia local encontrada",
          r.backup ? date(r.backup) : "Sem cópia visível nesta instalação",
        ],
      ]
    : [
        ["Versão da Suite", data.version],
        [
          "Banco de dados",
          "SQLite " +
            data.engine +
            " · " +
            (r.storage === "tab"
              ? "na aba"
              : r.storage === "memory"
                ? "em memória"
                : "em disco"),
        ],
        [
          "Tamanho lógico da base",
          (data.pageBytes / 1024).toLocaleString("pt-BR") + " KiB",
        ],
        [
          "Tempo de resposta p95",
          data.p95 === null
            ? "Aguardando amostras"
            : data.p95.toLocaleString("pt-BR") +
              " ms · " +
              data.samples +
              " chamadas",
        ],
        ["Erros de servidor na amostra", data.errors],
        ...(r.memory !== null
          ? [
              ["Memória do processo", Math.round(r.memory / 1048576) + " MiB"],
              ["Processo ativo", Math.floor((r.uptime ?? 0) / 60) + " min"],
            ]
          : []),
        ["Mensagens EAI pendentes", data.pending],
        ["Recibos confirmados", data.confirmed],
        ["Aprovações vencidas", data.late],
        ["Tarefas de IA na fila", data.active],
        ["Execuções para revisar", data.review],
      ];
  return (
    <section className="pad ctrl">
      <div className="between">
        <div>
          <h2>{security ? "Controles de acesso" : "Saúde da operação"}</h2>
          <small>{date(data.at)} · Atualização a cada 30 segundos</small>
        </div>
        <button
          className="btn"
          onClick={() =>
            downloadJson("EDY-controles-" + data.at, {
              at: data.at,
              version: data.version,
              indicadores: Object.fromEntries(fields),
            })
          }
        >
          Exportar indicadores
        </button>
      </div>
      <dl>
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {security ? (
        <p>
          Somente sessões web da empresa atual entram na contagem. A data da
          cópia indica a presença de um arquivo. Valide a restauração
          separadamente.
        </p>
      ) : (
        <>
          <p>
            Amostra das últimas 256 chamadas deste ambiente.{" "}
            {r.storage === "tab"
              ? "O navegador mede o processamento local na aba."
              : "A medição cobre as chamadas identificadas desta empresa no processo atual."}
          </p>
          <h3>Integrações com falha</h3>
          {!data.incidents.length ? (
            <p>Sem falha de entrega pendente na fila EAI.</p>
          ) : (
            data.incidents.map((item, i) => (
              <div className="between" key={i}>
                <b>{item.ref}</b>
                <span>
                  {item.state === "offline"
                    ? "Destino indisponível"
                    : "Sem confirmação"}{" "}
                  · {item.attempts} tentativa(s)
                </span>
                <small>{date(item.at)}</small>
              </div>
            ))
          )}
          <h3>Assistente nas últimas 24 horas</h3>
          {data.history.length ? (
            <dl>
              {data.history.map((item) => (
                <div key={item.state}>
                  <dt>{states[item.state] ?? item.state}</dt>
                  <dd>{item.n}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>Sem tarefas confirmadas no período.</p>
          )}
        </>
      )}
    </section>
  );
}
