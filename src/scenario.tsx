import { useEffect, useRef, useState } from "react";
import {
  UsersRound,
  Factory,
  MessagesSquare,
  Activity,
  FlaskConical,
  BookOpenCheck,
  Cable,
  Blocks,
  Workflow,
  Boxes,
  FileCheck2,
  Truck,
  Headset,
  ChartNoAxesCombined,
  ScanSearch,
  PanelsTopLeft,
  Play,
  Pause,
  Download,
  Check,
  FileJson,
  TriangleAlert,
  X,
  History,
  PackageCheck,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { money, date, orderNo, err, type Props, type Area } from "../shared";
import {
  steps,
  type Step,
  type Run,
  type Variant,
  type ScenarioOverview,
  type ScenarioEvent,
} from "../scenario";
import { routeParams } from "./reference";
import "./scenario.css";

type Product = {
  label: string;
  icon: LucideIcon;
  purpose: string;
  example: string;
  area?: Area;
  action: string;
};
const products = {
  crm: {
    label: "CRM",
    icon: UsersRound,
    purpose: "Clientes e propostas",
    example:
      "A equipe comercial registra a proposta aceita. Nome, cidade, produto e quantidade seguem juntos para o pedido.",
    area: "sales",
    action: "Ver pedidos",
  },
  enterprise: {
    label: "Enterprise",
    icon: BookOpenCheck,
    purpose: "Pedidos e financeiro",
    example:
      "O ERP transforma a proposta em venda, registra o valor a receber e concilia o pagamento depois da entrega.",
    area: "sales",
    action: "Ver pedidos",
  },
  connect: {
    label: "Connect",
    icon: Cable,
    purpose: "Troca de dados",
    example:
      "A integração envia o pedido com uma referência única. O recibo permite acompanhar o envio sem lançar a mesma venda duas vezes.",
    area: "ops",
    action: "Abrir monitoramento",
  },
  protheus: {
    label: "Protheus Lab",
    icon: Blocks,
    purpose: "Cadastros do ERP",
    example:
      "O laboratório converte cliente, loja e produto para os códigos do destino. A equipe pode conferir os campos do pedido e o retorno da integração.",
    area: "lab",
    action: "Abrir laboratório",
  },
  flow: {
    label: "Flow",
    icon: Workflow,
    purpose: "Aprovações",
    example:
      "A gestão autoriza a venda no percurso. Em compras, valores acima de R$ 5.000 também passam pelo financeiro.",
    area: "exchange",
    action: "Abrir compras",
  },
  eai: {
    label: "EAI",
    icon: MessagesSquare,
    purpose: "Mensagens do ERP",
    example:
      "Confira a aba Mensagens EAI. Se a confirmação se perder, recupere o mesmo recibo e verifique que houve apenas um lançamento.",
    area: "exchange",
    action: "Abrir Flow e EAI",
  },
  industry: {
    label: "Industry",
    icon: Factory,
    purpose: "Produção e qualidade",
    example:
      "Planeje uma ordem de produção, acompanhe as peças e libere para o estoque somente os produtos aprovados pela inspeção.",
    area: "industry",
    action: "Abrir indústria",
  },
  control: {
    label: "Control Center",
    icon: Activity,
    purpose: "Saúde e segurança",
    example:
      "Confira a fila de integração, veja o tempo de resposta e consulte a atividade dos usuários na área de Monitoramento.",
    area: "ops",
    action: "Abrir monitoramento",
  },
  cases: {
    label: "Simulações",
    icon: FlaskConical,
    purpose: "Testes de operação",
    example:
      "Experimente dez situações em bases temporárias, de uma entrega parcial à recuperação da fila após uma falha.",
    area: "cases",
    action: "Escolher um teste",
  },
  warehouse: {
    label: "Warehouse",
    icon: Boxes,
    purpose: "Estoque e separação",
    example:
      "A reserva diminui o saldo disponível. Os produtos continuam no armazém até a saída da carga.",
    area: "wms",
    action: "Ver estoque",
  },
  fiscal: {
    label: "Fiscal",
    icon: FileCheck2,
    purpose: "Notas fiscais",
    example:
      "A equipe confere o produto, a quantidade e o valor. Se houver divergência, a expedição aguarda a correção da nota.",
    area: "fiscal",
    action: "Ver conferências",
  },
  logistics: {
    label: "Logística",
    icon: Truck,
    purpose: "Transporte e entrega",
    example:
      "No despacho, a transportadora devolve um código de rastreio. Cada atualização da viagem fica associada ao pedido.",
    area: "tms",
    action: "Ver entregas",
  },
  helpdesk: {
    label: "Help Desk",
    icon: Headset,
    purpose: "Atendimento",
    example:
      "O atendimento abre um chamado ligado à remessa, acompanha o atraso e confirma a solução com o comprovante de entrega.",
    area: "hub",
    action: "Ver tarefas",
  },
  intelligence: {
    label: "Intelligence",
    icon: ChartNoAxesCombined,
    purpose: "Indicadores",
    example:
      "Os indicadores mostram vendas, prazos, valores recebidos e chamados da operação. A equipe pode conferir os totais e exportar o resumo.",
    area: "bi",
    action: "Ver indicadores",
  },
  assistant: {
    label: "Assistente",
    icon: ScanSearch,
    purpose: "Consultas e tarefas",
    example:
      "Peça para localizar um pedido ou executar uma venda completa. Depois de confirmar, você pode trabalhar em outra tela e acompanhar a execução.",
    action: "Consultar assistente",
  },
  hub: {
    label: "Central",
    icon: PanelsTopLeft,
    purpose: "Operação diária",
    example:
      "A Central reúne o andamento dos pedidos, tarefas em aberto e acessos aos demais sistemas da EDY Suite.",
    area: "hub",
    action: "Abrir Central",
  },
} satisfies Record<string, Product>;
type Key = keyof typeof products;
const groups: [string, Key[]][] = [
  ["Comercial", ["crm", "enterprise", "connect", "eai"]],
  ["Preparação", ["protheus", "flow", "industry", "warehouse"]],
  ["Expedição e suporte", ["fiscal", "logistics", "helpdesk", "cases"]],
  ["Gestão", ["intelligence", "assistant", "hub", "control"]],
];
const actions: Record<Step, [Key, string, string]> = {
  crm: ["crm", "Aceitar proposta", "A oportunidade comercial vira uma venda."],
  enterprise: [
    "enterprise",
    "Criar pedido",
    "O ERP usa os dados da proposta para registrar os quatro coletores.",
  ],
  connect: [
    "connect",
    "Enviar pelo Connect",
    "O pedido recebe uma referência única para que a integração possa identificar um reenvio.",
  ],
  protheus: [
    "protheus",
    "Conferir no Protheus Lab",
    "Cliente, loja e produto são convertidos para os códigos usados no destino.",
  ],
  flow: [
    "flow",
    "Aprovar no Flow",
    "A decisão da gestão libera a venda para a equipe do armazém.",
  ],
  reserve: [
    "warehouse",
    "Reservar estoque",
    "Quatro unidades ficam reservadas para este pedido. O saldo físico permanece igual.",
  ],
  pick: [
    "warehouse",
    "Confirmar separação",
    "A equipe retira os coletores da prateleira e prepara o volume para envio.",
  ],
  fiscal: [
    "fiscal",
    "Solicitar autorização da nota",
    "O Fiscal confere a venda antes de liberar a carga e gerar a conta a receber.",
  ],
  ship: [
    "logistics",
    "Despachar carga",
    "As quatro unidades saem do estoque e a transportadora registra o rastreio.",
  ],
  tracking: [
    "logistics",
    "Consultar transportadora",
    "A última posição da carga ajuda a equipe a prever a entrega.",
  ],
  helpdesk: [
    "helpdesk",
    "Abrir chamado",
    "O atendimento registra a solicitação do cliente com os dados do transporte.",
  ],
  deliver: [
    "logistics",
    "Confirmar entrega",
    "O comprovante encerra o transporte e resolve o chamado ligado à remessa.",
  ],
  cash: [
    "enterprise",
    "Conciliar pagamento",
    "O financeiro confere o recebimento e baixa o valor em aberto.",
  ],
};
const variants: Record<Variant, string> = {
  standard: "Venda sem imprevistos",
  retry: "Recusa da nota fiscal",
  delay: "Atraso na entrega",
};
const tag = (id: number) => "Percurso " + String(id).padStart(3, "0");
const nameOf = (r: Pick<Run, "id" | "orderId">) =>
  r.orderId ? orderNo(r.orderId) : tag(r.id);

function Directory({ navigate, consult }: Props) {
  const [key, choose] = useState<Key>("crm");
  const current: Product = products[key];
  const Icon = current.icon;
  const info = useRef<HTMLDivElement>(null);
  function select(k: Key) {
    choose(k);
    if (matchMedia("(max-width:760px)").matches)
      requestAnimationFrame(() =>
        info.current?.scrollIntoView({ block: "nearest" }),
      );
  }
  return (
    <section className="ecoMap panel" aria-label="Produtos da EDY Suite">
      <div className="ecoGrid">
        {groups.map(([name, keys]) => (
          <section key={name}>
            <h2>{name}</h2>
            {keys.map((k) => {
              const p = products[k],
                Glyph = p.icon;
              return (
                <button
                  key={k}
                  aria-pressed={key === k}
                  onClick={() => select(k)}
                >
                  <Glyph />
                  <span>
                    <b>{p.label}</b>
                    <small>{p.purpose}</small>
                  </span>
                </button>
              );
            })}
          </section>
        ))}
      </div>
      <div className="ecoDescription" ref={info}>
        <div aria-live="polite">
          <h3>
            <Icon />
            EDY {current.label}
          </h3>
          <p>{current.example}</p>
        </div>
        <button
          className="btn"
          onClick={() =>
            current.area
              ? navigate(current.area)
              : consult("O que você pode fazer?")
          }
        >
          {current.action}
        </button>
      </div>
    </section>
  );
}
function exportRun(r: Run) {
  const file = new Blob(
    [
      JSON.stringify(
        { simulation: true, scope: "Simulação de funcionamento", run: r },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "EDY-percurso-" + r.id + ".json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
function Receipt({
  event,
  close,
}: {
  event: ScenarioEvent;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label="Registro da integração"
      className="ecoReceipt"
      onClose={close}
    >
      <header>
        <h2>{event.ref}</h2>
        <button aria-label="Fechar" onClick={() => dialog.current?.close()}>
          <X />
        </button>
      </header>
      <div className="pad stack">
        <small>Simulação de funcionamento · {date(event.at)}</small>
        <h3>{event.title}</h3>
        <p>{event.detail}</p>
        <pre>{JSON.stringify(event.payload, null, 2)}</pre>
      </div>
    </dialog>
  );
}
function Timeline({
  run,
  inspect,
}: {
  run: Run;
  inspect: (e: ScenarioEvent) => void;
}) {
  return (
    <section className="panel ecoTimeline">
      <div className="between">
        <h2>Histórico do pedido</h2>
        <button className="link" onClick={() => exportRun(run)}>
          <Download />
          Exportar JSON
        </button>
      </div>
      <ol>
        {[...run.events].reverse().map((e, i) => {
          const [system] = actions[e.step],
            Icon = products[system].icon;
          return (
            <li
              key={run.id + "-" + (run.events.length - i)}
              className={e.failed ? "ecoFailed" : ""}
            >
              <Icon />
              <div>
                <small>
                  {products[system].label} · {date(e.at)}
                </small>
                <h3>{e.title}</h3>
                <p>{e.detail}</p>
              </div>
              <button
                className="btn"
                onClick={() => inspect(e)}
                aria-label={"Ver registro " + e.ref}
              >
                <FileJson />
                {e.ref}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default function Ecosystem(props: Props) {
  const { api, simulation, tick, consult, navigate } = props;
  const initial = Number(routeParams().get("run"));
  const [selected, pick] = useState(
    simulation && Number.isSafeInteger(initial) && initial > 0 ? initial : 0,
  );
  const [overview, set] = useState<ScenarioOverview>();
  const [variant, choose] = useState<Variant>("standard");
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [repeat, reload] = useState(0),
    [auto, play] = useState(false),
    [receipt, inspect] = useState<ScenarioEvent>();
  const submit = useRef(false),
    revision = useRef(0),
    requestKey = useRef({ payload: "", key: "" });
  const run = overview?.run,
    latest = run?.events.at(-1);
  const failed = !!latest?.failed;
  const next = run?.next;
  const current = next ? actions[next] : null;
  const count = run
    ? steps.filter((s) => run.events.some((e) => e.step === s && !e.failed))
        .length
    : 0;
  const running = !!(selected && run && selected === run.id);
  useEffect(() => {
    if (!simulation) return;
    const token = ++revision.current;
    api<ScenarioOverview>(
      "/scenario/overview" + (selected ? "?id=" + selected : ""),
    )
      .then((v) => {
        if (token === revision.current) {
          set(v);
          fail("");
        }
      })
      .catch((e) => {
        if (token === revision.current) fail(err(e));
      });
    return () => {
      revision.current++;
    };
  }, [selected, tick, repeat, api, simulation]);
  function view(id: number) {
    play(false);
    fail("");
    pick(id);
    history.replaceState(null, "", "#scenario" + (id ? "?run=" + id : ""));
    window.scrollTo(0, 0);
  }
  async function perform(start = false) {
    if (submit.current || (!start && !run?.next)) return;
    submit.current = true;
    wait(true);
    fail("");
    const body = start ? { variant } : { id: run!.id, version: run!.version };
    const fingerprint = JSON.stringify(body);
    if (requestKey.current.payload !== fingerprint)
      requestKey.current = { payload: fingerprint, key: crypto.randomUUID() };
    const token = ++revision.current;
    try {
      const fresh = await api<Run>(
        "/scenario/" + (start ? "start" : "advance"),
        body,
        requestKey.current.key,
      );
      if (token !== revision.current) return;
      requestKey.current.payload = "";
      set((old) => ({
        run: fresh,
        history: [
          {
            id: fresh.id,
            customer: fresh.customer,
            next: fresh.next,
            variant: fresh.variant,
            orderId: fresh.orderId,
          },
          ...(old?.history || []).filter((h) => h.id !== fresh.id),
        ].slice(0, 20),
      }));
      if (start) view(fresh.id);
      if (!fresh.next || fresh.events.at(-1)?.failed) play(false);
    } catch (e) {
      play(false);
      fail(err(e));
    } finally {
      submit.current = false;
      wait(false);
    }
  }
  useEffect(() => {
    if (!auto || busy || error || !running || !next || receipt) return;
    const timer = window.setTimeout(() => void perform(), 2200);
    return () => window.clearTimeout(timer);
  }, [auto, busy, error, run, running, next, receipt]);
  useEffect(() => {
    function pause() {
      if (
        document.hidden ||
        document.querySelector("dialog[open],.work[inert]")
      )
        play(false);
    }
    document.addEventListener("visibilitychange", pause);
    const observer = new MutationObserver(pause);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "inert"],
    });
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", pause);
    };
  }, []);
  const historyList = overview?.history || [];
  const previous = historyList.length > 0 && (
    <label className="ecoHistory">
      <span>
        <History />
        Percursos recentes
      </span>
      <select
        aria-label="Percursos recentes"
        disabled={busy}
        value={selected}
        onChange={(e) => view(Number(e.target.value))}
      >
        <option value="0">Visão geral</option>
        {run && selected && !historyList.some((r) => r.id === selected) && (
          <option value={run.id}>{nameOf(run)}</option>
        )}
        {historyList.map((h) => (
          <option key={h.id} value={h.id}>
            {nameOf(h)} · {h.next ? "Em andamento" : "Concluído"}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="ecosystem">
      <div className="heading">
        <div>
          <h1>
            {running ? nameOf(run) + " · " + run.customer : "Ecossistema EDY"}
          </h1>
          <p>
            {running
              ? variants[run.variant] + " · " + run.city
              : "Acompanhe uma venda do pedido ao caixa ou escolha uma área para explorar."}
          </p>
        </div>
        {previous}
      </div>
      {error && (
        <div role="alert" className="panel pad between ecoError">
          <span>{error}</span>
          <div className="actions">
            <button className="btn" onClick={() => reload(repeat + 1)}>
              <RefreshCw />
              Atualizar percurso
            </button>
            {selected > 0 && (
              <button className="btn" onClick={() => view(0)}>
                Visão geral
              </button>
            )}
          </div>
        </div>
      )}
      {!selected && (
        <>
          {simulation && (
            <section className="ecoLaunch panel">
              <div>
                <small>Simulação de funcionamento</small>
                <h2>Da proposta ao pagamento</h2>
                <p>
                  Uma distribuidora pediu quatro coletores. Acompanhe o pedido e
                  veja o que muda em cada área.{" "}
                  {import.meta.env.MODE === "showcase" &&
                    "Use apenas dados de exemplo. A simulação fica nesta aba."}
                </p>
              </div>
              <div className="ecoStart">
                <label>
                  Escolha uma situação
                  <select
                    disabled={busy}
                    value={variant}
                    onChange={(e) => choose(e.target.value as Variant)}
                  >
                    {(Object.keys(variants) as Variant[]).map((k) => (
                      <option key={k} value={k}>
                        {variants[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary"
                  disabled={!overview || busy || !!error}
                  onClick={() => void perform(true)}
                >
                  <Play />
                  Iniciar venda
                </button>
              </div>
            </section>
          )}
          {run && (
            <div className="between ecoResume">
              <span>
                Último percurso · {nameOf(run)} · {latest?.title}
              </span>
              <button
                className="link"
                disabled={busy}
                onClick={() => view(run.id)}
              >
                {run.next ? "Continuar percurso" : "Ver resultado"}
              </button>
            </div>
          )}
          <Directory {...props} />
        </>
      )}
      {selected > 0 && !running && !error && (
        <p role="status">Consultando o pedido…</p>
      )}
      {running && (
        <>
          <section
            className="ecoProgress panel"
            aria-label="Andamento da venda"
          >
            <div className="between">
              <small>Simulação de funcionamento · {tag(run.id)}</small>
              <b>
                {count} de {steps.length} etapas
              </b>
            </div>
            <div className="ecoMeter" aria-hidden="true">
              {steps.map((s, i) => (
                <i
                  key={s}
                  className={i < count ? "done" : s === next ? "active" : ""}
                />
              ))}
            </div>
            <div className="ecoDecision">
              <div
                aria-live="polite"
                aria-atomic="true"
                className={failed ? "ecoFailed" : ""}
              >
                <small>
                  {failed ? <TriangleAlert /> : <Check />}
                  {latest?.title}
                </small>
                <h2>
                  {current ? products[current[0]].label : "Venda concluída"}
                </h2>
                <p>
                  {failed
                    ? latest?.detail
                    : next === "helpdesk" && run.variant === "delay"
                      ? "A transportadora informou atraso. O atendimento vai vincular a ocorrência ao chamado do cliente."
                      : current
                        ? current[2]
                        : "A entrega foi confirmada, o chamado foi encerrado e o pagamento entrou no caixa."}
                </p>
              </div>
              <div className="actions">
                {current ? (
                  <>
                    {!auto && (
                      <button
                        className="primary"
                        disabled={busy || !!error}
                        onClick={() => void perform()}
                      >
                        {failed ? "Corrigir e reenviar" : current[1]}
                      </button>
                    )}
                    {!failed && (
                      <button
                        className="btn"
                        disabled={busy || !!error}
                        onClick={() => play(!auto)}
                      >
                        {auto ? (
                          <>
                            <Pause />
                            Pausar
                          </>
                        ) : (
                          <>
                            <Play />
                            Executar automático
                          </>
                        )}
                      </button>
                    )}
                  </>
                ) : (
                  <button className="primary" onClick={() => navigate("bi")}>
                    <ChartNoAxesCombined />
                    Conferir indicadores
                  </button>
                )}
              </div>
            </div>
            {current && !auto && !failed && (
              <p className="ecoHint">
                No modo automático, a venda avança até o pagamento ou uma recusa
                da nota. O estoque da simulação será atualizado.
              </p>
            )}
            {auto && (
              <p role="status">
                O percurso avança sozinho até a conclusão ou uma recusa fiscal.
                Você pode pausar a qualquer momento.
              </p>
            )}
          </section>
          <div className="ecoSplit">
            <div className="stack ecoFacts">
              <section className="panel">
                <h2>Resumo da venda</h2>
                <dl>
                  {[
                    ["Produto", run.qty + " × " + run.product],
                    ["Valor", money(run.totalCents)],
                    [
                      next ? "Estoque físico" : "Estoque ao concluir",
                      run.stock + " un.",
                    ],
                    [
                      next ? "Disponível" : "Livre ao concluir",
                      run.available + " un.",
                    ],
                    ["Nota fiscal", run.invoice || "Aguardando"],
                    ["Rastreio", run.tracking || "Aguardando"],
                    ["Chamado", run.ticket || "Aguardando"],
                    ["Recebido", money(run.receivedCents)],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    play(false);
                    consult("Como está o percurso " + run.id + "?");
                  }}
                >
                  <ScanSearch />
                  Perguntar ao assistente
                </button>
                {run.orderId && (
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => navigate("hub", run.orderId!)}
                  >
                    <PackageCheck />
                    Ver pedido na Central
                  </button>
                )}
              </section>
              <button className="btn" disabled={busy} onClick={() => view(0)}>
                Voltar ao ecossistema
              </button>
            </div>
            <Timeline
              run={run}
              inspect={(event) => {
                play(false);
                inspect(event);
              }}
            />
          </div>
        </>
      )}
      {receipt && <Receipt event={receipt} close={() => inspect(undefined)} />}
    </div>
  );
}
