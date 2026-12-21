import { useState } from "react";
import { Play, CircleCheck, RotateCcw } from "lucide-react";
import { type Props, type Area, err, areaName } from "../shared";
import type { CaseId, Proof } from "../server/cases";
import "./cases.css";
const list: [CaseId, string, string, Area][] = [
  [
    "offline",
    "ERP indisponível",
    "A compra de R$ 7.200 foi aprovada, mas o ERP está fora do ar. O que acontece com o documento?",
    "exchange",
  ],
  [
    "duplicate",
    "Resposta perdida",
    "O ERP recebeu a compra e a conexão caiu antes da resposta. Veja se a nova tentativa gera uma segunda compra.",
    "exchange",
  ],
  [
    "invoice",
    "Nota divergente",
    "A venda tem quatro coletores e a nota traz cinco. Confira o que impede o despacho e quando o valor chega ao caixa.",
    "scenario",
  ],
  [
    "supply",
    "Estoque insuficiente",
    "Há dois coletores disponíveis e o cliente pediu quatro. Acompanhe a reposição e a reserva.",
    "wms",
  ],
  [
    "partial",
    "Entrega parcial",
    "Cinco coletores viajam em duas remessas. A primeira já chegou. Veja o saldo a entregar.",
    "batches",
  ],
  [
    "return",
    "Devolução",
    "O cliente devolveu dois coletores. Confira o efeito no estoque e no valor líquido da venda.",
    "batches",
  ],
  [
    "maintenance",
    "Parada industrial",
    "Um sensor falhou na montagem. Confira o bloqueio da linha e o saldo liberado pela inspeção após o reparo.",
    "industry",
  ],
  [
    "conflict",
    "Edição simultânea",
    "Dois operadores tentam reservar o mesmo pedido usando a mesma versão do documento.",
    "wms",
  ],
  [
    "access",
    "Acesso negado",
    "Uma pessoa com perfil de consulta tenta reservar um pedido. Confira se o documento ficou intacto.",
    "ops",
  ],
  [
    "assistant",
    "Tarefa do assistente",
    "Prepare uma reserva e confirme a execução em segundo plano dentro deste ensaio.",
    "hub",
  ],
];
export default function Cases({ api, navigate }: Props) {
  const [selected, select] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [results, save] = useState<Partial<Record<CaseId, Proof>>>({});
  const [key, title, description, area] = list[selected];
  const result = results[key];
  async function run() {
    wait(true);
    fail("");
    try {
      const proof = await api<Proof>("/cases/run?key=" + key);
      save((prev) => ({ ...prev, [key]: proof }));
    } catch (e) {
      fail(err(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>Simulações de operação</h1>
          <p>
            Cada teste usa uma base temporária e preserva os documentos da sua
            sessão.
          </p>
        </div>
        <b>
          {Object.keys(results).length} de {list.length} conferidas
        </b>
      </div>
      <div className="panel simLab">
        <div
          className="simChoices"
          role="group"
          aria-label="Situações de operação"
        >
          {list.map(([id, name], i) => (
            <button
              key={id}
              disabled={busy}
              aria-pressed={i === selected}
              onClick={() => {
                select(i);
                fail("");
              }}
            >
              {name}
              {results[id] && <CircleCheck aria-label="Conferida" />}
            </button>
          ))}
        </div>
        <section>
          <small>{areaName[area]}</small>
          <h2>{title}</h2>
          <p>{description}</p>
          <button className="primary" disabled={busy} onClick={run}>
            {result ? <RotateCcw /> : <Play />}
            {busy
              ? "Conferindo…"
              : result
                ? "Repetir simulação"
                : key === "assistant"
                  ? "Autorizar reserva de teste"
                  : "Executar simulação"}
          </button>
          {error && <p role="alert">{error}</p>}
          <div aria-live="polite">
            {result && !error && !busy && (
              <>
                <ol>
                  {result.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                <div className="simProof">
                  <strong>{result.result}</strong>
                  <p>Alterações registradas no ensaio · {result.writes}</p>
                </div>
                <button className="btn" onClick={() => navigate(area)}>
                  Abrir {areaName[area]}
                </button>
              </>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
