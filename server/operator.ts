import type { DatabaseSync } from "node:sqlite";
import {
  allowed,
  areaName,
  areas,
  money,
  orderNo,
  stageName,
  type Actor,
  type Area,
  type Order,
} from "../shared.ts";
import type { Step } from "../scenario.ts";
import * as lab from "./lab.ts";
import { retrieve } from "./knowledge.ts";
import { report as riskReport } from "./analysis.ts";

type Link = {
  label: string;
  area: Area;
  id?: number;
  run?: number;
  source?: "xml" | "crm" | "enterprise" | "helpdesk";
  days?: number;
};
export type Plan = {
  answer: string;
  links: Link[];
  evidence?: { heading: string; items: string[]; note?: string };
  action?: {
    area: Area;
    route: string;
    body: Record<string, unknown>;
    label: string;
  };
  choices?: string[];
  show?: boolean;
};

const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const aliases: [Area, RegExp][] = [
  ["cases", /\b(ensaios|simulacoes)\b/],
  ["exchange", /\b(flow|eai|compras)\b/],
  ["industry", /\b(industria|fabrica|pcp|mrp|producao)\b/],
  ["scenario", /\b(ecossistema|percurso|simulacao|demonstracao)\b/],
  ["ops", /\b(monitoramento|integracoes|auditoria|falhas|operacoes)\b/],
  ["batches", /\b(agrupados?|grupos?|parcelas?|devolucao|devolucoes)\b/],
  ["lab", /\b(protheus|lab|mapeamento|advpl)\b/],
  ["bi", /\b(intelligence|bi|indicadores|relatorios?|dashboard)\b/],
  ["fiscal", /\b(fiscal|notas?|nf-?e|xml)\b/],
  [
    "tms",
    /\b(tms|logistica|entregas?|remessas?|transporte|rastreio|expedicao)\b/,
  ],
  ["wms", /\b(warehouse|armazem|estoque|wms|produtos?|reservas?|separacao)\b/],
  ["sales", /\b(vendas?|pedidos?|clientes?|comercial)\b/],
  ["hub", /\b(central|inicio|portal|tarefas?|pendencias)\b/],
];
const identify = (s: string) => aliases.find(([, re]) => re.test(s))?.[0];
const examples: Partial<Record<Area, string>> = {
  industry: "Abrir indústria",
  exchange: "Abrir Flow",
  cases: "Abrir simulações",
  scenario: "Iniciar percurso com atraso",
  ops: "Falhas de acesso",
  sales: "Pedidos do cliente Horizonte",
  hub: "Minhas tarefas",
  wms: "Saldo do COL-100",
  lab: "Simular PV-00001 no Protheus",
  fiscal: "Notas divergentes",
  tms: "Entregas em atraso",
  batches: "Entregas parciais",
  bi: "Total em vendas",
};
const stepName: Record<Step, string> = {
  crm: "Registrar a proposta",
  enterprise: "Criar o pedido",
  connect: "Simular o envio pelo Connect",
  protheus: "Gerar o recibo do Protheus Lab",
  flow: "Simular a aprovação no Flow",
  reserve: "Reservar o estoque",
  pick: "Separar os produtos",
  fiscal: "Processar a nota",
  ship: "Despachar o pedido",
  tracking: "Registrar o rastreio",
  helpdesk: "Abrir o chamado",
  deliver: "Registrar a entrega e encerrar o chamado",
  cash: "Liquidar o recebível",
};
const answer = (answer: string, links: Link[] = []): Plan => ({
  answer,
  links,
});
const denied = () => answer("Seu perfil não permite esta operação.");
const open = (area: Area, id?: number): Link => ({
  area,
  label: areaName[area] + (id ? " · " + orderNo(id) : ""),
  ...(id ? { id } : {}),
});
const journey = (run: number): Link => ({
  area: "scenario",
  label: "Percurso " + run,
  run,
});
const guide = (area: Area, msg: string, id?: number): Plan =>
  answer(msg, [open(area, id)]);
const taskPrefix =
  /^(?:crie|criar|cria|adicionar|adicione|abrir|abra|registrar|registre|nova)\s+(?:uma )?tarefa\b/;
const finishPrefix =
  /^(?:concluir|conclua|finalizar|finalize|encerrar|encerre|fechar|feche|resolver|resolva) (?:a )?tarefa\b/;
const change: [RegExp, Area, string, string, Order["status"]?][] = [
  [
    /^(?:libere|liberar|soltar|solte|desfazer|desfaca|cancelar|cancele) (?:a )?reserva\b/,
    "wms",
    "release",
    "Liberar reserva",
    "reserved",
  ],
  [
    /^(?:reservar|reserve|reserva|fazer reserva)\b/,
    "wms",
    "reserve",
    "Reservar estoque",
    "confirmed",
  ],
  [
    /^(?:separar|separe|separa|confirmar (?:a )?separacao)\b/,
    "wms",
    "pick",
    "Confirmar separação",
    "reserved",
  ],
  [
    /^(?:cancelar|cancele|cancela)\b/,
    "sales",
    "cancel",
    "Cancelar pedido",
    "confirmed",
  ],
  [
    /^(?:simular|simule|simula)\b/,
    "lab",
    "simulate",
    "Simular no Protheus Lab",
  ],
  [
    /^(?:despachar|despache|despacha|expedir|registrar despacho)\b/,
    "tms",
    "ship",
    "Despachar",
    "picked",
  ],
  [
    /^(?:registrar|registre|anotar|anote|abrir|abra|informar|informe) (?:uma? )?(?:ocorrencia|incidente|progresso|atraso|atualizacao)\b/,
    "tms",
    "event",
    "Registrar evento",
    "shipped",
  ],
  [
    /^(?:entregar|entregue|(?:confirmar|confirme|registrar|registre) (?:a )?entrega)\b/,
    "tms",
    "deliver",
    "Confirmar entrega",
    "shipped",
  ],
  [
    /^(?:devolver|devolva|registrar devolucao)\b/,
    "batches",
    "return",
    "Registrar devolução",
    "delivered",
  ],
];

// Apenas verbos explícitos preparam alterações. Toda escrita ocorre após a confirmação.
export function plan(
  db: DatabaseSync,
  actor: Actor,
  text: string,
  simulation: boolean,
  context?: number,
): Plan | undefined {
  const can = (area: Area) =>
    allowed(actor.role, area) &&
    (!["scenario", "cases"].includes(area) || simulation);
  const write = (area: Area) => actor.role !== "viewer" && can(area);
  const taskArea = (area: Area) =>
    can(area) && area !== "cases" && (area !== "hub" || actor.role === "admin");
  const prepare = (
    area: Area,
    route: string,
    body: Record<string, unknown>,
    label: string,
    link = open(area),
  ): Plan =>
    write(area)
      ? { answer: label, links: [link], action: { area, route, body, label } }
      : denied();
  const raw = text.trim().replace(/\s+/g, " ");
  const phrase = fold(raw)
    .replace(/[.!?]+$/, "")
    .replace(/^(?:por favor,? |pode |voce pode |quero |preciso )+/, "");
  if (/^(?:diagnostico (?:da fila |de )?eai|resumo da fila eai|quais mensagens estao pendentes)$/.test(phrase)) {
    if (!can("exchange") || !["admin", "lab"].includes(actor.role)) return denied();
    const counts = db.prepare(
      "SELECT state, count(*) AS total FROM exchange_queue WHERE state <> 'confirmed' GROUP BY state",
    ).all();
    const total = counts.reduce((n, row) => n + Number(row.total), 0);
    const links = [open("exchange")];
    if (!total) return { answer: "Sem mensagens EAI pendentes de confirmação.", links };
    const messages = db.prepare(
      "SELECT ref, company, branch, state, attempts FROM exchange_queue WHERE state <> 'confirmed' ORDER BY CASE state WHEN 'unknown' THEN 0 WHEN 'offline' THEN 1 ELSE 2 END, at, id LIMIT 5",
    ).all();
    const unknown = Number(counts.find(row => row.state === "unknown")?.total ?? 0);
    const offline = Number(counts.find(row => row.state === "offline")?.total ?? 0);
    const answer = "Fila EAI · " + total + " pendente(s). " + unknown +
      " sem confirmação, " + offline + " com destino indisponível e " +
      (total - unknown - offline) + " para envio.";
    return {
      answer, links,
      evidence: {
        heading: "Ordem sugerida de conferência",
        items: messages.map(row => [
          row.ref, "Empresa " + row.company + " / Filial " + row.branch,
          "Tentativas " + row.attempts,
          row.state === "unknown" ? "Confira o recibo antes de reenviar. Reutilize a mesma chave."
            : row.state === "offline" ? "Confira a disponibilidade do destino antes de recuperar."
              : "Pronta para o primeiro envio.",
        ].join(" · ")),
        note: "Até cinco referências por consulta. Nenhuma mensagem foi enviada ou alterada.",
      },
    };
  }
  if (
    /^(?:abrir|criar|abrir os|abrir as|criar as) (?:tarefas|chamados) do relatorio de riscos$/.test(
      phrase,
    )
  )
    return riskReport(db, actor, true);
  if (
    /^(?:(?:gerar|gere|ver|mostrar|analisar|analise) (?:o )?)?(?:relatorio de riscos|diagnostico operacional|anomalias de estoque|riscos operacionais|inconsistencias financeiras)$/.test(
      phrase,
    ) ||
    /^verifique (?:quais )?(?:os )?pedidos (?:estao )?(?:em atraso|atrasados)\b/.test(
      phrase,
    )
  )
    return riskReport(db, actor);
  if (
    /^(?:como (?:funciona[m]?|fazer|posso|eu|reservar|separar|criar|registrar|aprovar|importar|conferir|devolver|simular|emitir|restaurar|verificar|corrigir|reprocessar|usar|abrir|acompanhar|fabricar)|explique|documentacao|buscar no guia|guia)\b/.test(
      phrase,
    ) &&
    !/^(?:como funciona o assistente)$/.test(phrase)
  )
    return retrieve(actor, phrase, simulation);
  const main = phrase.split(":")[0].trim();
  const tail = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1).trim() : "";
  const active = (
    id: number,
    note: number | null = null,
    task: number | null = null,
  ): Plan | undefined => {
    if (!simulation) return;
    const found = db
      .prepare(
        "SELECT id FROM scenario_runs WHERE next IS NOT NULL AND (orderId=? OR noteId=? OR taskId=?)",
      )
      .get(id, note, task);
    if (found)
      return answer(
        "Este registro faz parte de um percurso em andamento. Continue pelo Ecossistema com um administrador.",
        can("scenario") ? [journey(Number(found.id))] : [],
      );
  };
  if (
    /^(?:ajuda|comandos|o que (?:voce )?(?:faz|pode fazer|consegue fazer)|como funciona o assistente|ver paineis|listar modulos)$/.test(
      phrase,
    )
  ) {
    const visible = areas.filter(can);
    return {
      answer:
        actor.role === "viewer"
          ? "Posso buscar registros e abrir as telas disponíveis para consulta."
          : "Posso localizar registros, abrir painéis e preparar uma ação por vez. Confira o resumo antes de confirmar. Para anexar arquivos, use a tela de origem.",
      links: visible.map((a) => open(a)),
      choices: [
        "Como funcionam as tarefas?",
        ...(["admin", "wms", "tms", "fiscal", "viewer"].includes(actor.role)
          ? ["Relatório de riscos"]
          : []),
        ...visible.flatMap((a) =>
          examples[a] && (actor.role !== "viewer" || a !== "lab")
            ? [examples[a]!]
            : [],
        ),
      ],
    };
  }
  if (
    taskPrefix.test(main) &&
    !/^(?:abra|abrir) tarefa\s*#?\d+$/.test(phrase)
  ) {
    if (!write("hub")) return denied();
    const suffix = main
      .replace(taskPrefix, "")
      .replace(/^\s*(?:para (?:o |a )?|em |no |na |de |do |da )?/, "");
    const area =
      identify(suffix) ||
      (!suffix
        ? actor.role === "admin"
          ? "hub"
          : (actor.role as Area)
        : undefined);
    if (!area || tail.length < 4 || tail.length > 150)
      return guide(
        "hub",
        "Informe a área e um título de 4 a 150 caracteres, como “Criar tarefa em Fiscal: conferir fatura”.",
      );
    if (!taskArea(area)) return denied();
    return prepare(
      "hub",
      "task",
      { title: tail, area },
      "Criar tarefa em " + areaName[area] + " · " + tail,
    );
  }
  if (
    finishPrefix.test(main) ||
    /^(?:minhas |listar |ver |mostrar |buscar |procurar |abrir |abra |quais (?:sao )?as )?(?:tarefas?|pendencias)\b/.test(
      phrase,
    )
  ) {
    const finishing = finishPrefix.test(main);
    if (finishing && !write("hub")) return denied();
    const id = Number(phrase.match(/\btarefa\s*#?(\d{1,9})\b/)?.[1]);
    if (
      finishing &&
      (!id || !/^#?\d{1,9}$/.test(phrase.replace(finishPrefix, "").trim()))
    )
      return guide(
        "hub",
        "Indique uma tarefa pelo número. Consulte a lista com “Minhas tarefas”.",
      );
    const search =
      phrase.match(
        /(?:tarefas?|pendencias) (?:sobre |contendo |com |de )?["“]?(.+?)["”]?$/,
      )?.[1] || "";
    const panel = identify(search);
    const keyword =
      id ||
      panel ||
      /^(?:em aberto|abertas|pendentes|concluidas|encerradas)$/.test(search)
        ? ""
        : search;
    const rows = db
      .prepare(
        "SELECT id,title,version,done,area FROM tasks WHERE area IN (SELECT value FROM json_each(?)) AND instr(fold(title),?)>0 AND ((?=0 AND (done IS NOT NULL)=?) OR id=?) ORDER BY id DESC LIMIT 8",
      )
      .all(
        JSON.stringify(
          areas.filter((a) => taskArea(a) && (!panel || panel === a)),
        ),
        keyword,
        id || 0,
        +/concluida|encerrada/.test(phrase),
        id || 0,
      );
    if (!rows.length)
      return guide(
        "hub",
        id ? "Tarefa indisponível." : "Nenhuma tarefa encontrada nesta fila.",
      );
    if (finishing) {
      const t = rows[0];
      if (t.done) return guide("hub", "Essa tarefa já foi concluída.");
      return (
        active(0, null, id) ??
        prepare(
          "hub",
          "finish",
          { id, version: t.version },
          "Concluir tarefa #" + id + " · " + t.title,
        )
      );
    }
    return {
      ...guide(
        "hub",
        rows
          .map(
            (t) =>
              "#" +
              t.id +
              " · " +
              areaName[t.area as Area] +
              " · " +
              t.title +
              (t.done ? " · Concluída" : ""),
          )
          .join("\n"),
      ),
      choices: write("hub")
        ? rows
            .filter((t) => !t.done)
            .slice(0, 3)
            .map((t) => "Concluir tarefa " + t.id)
        : [],
    };
  }

  if (
    /^(?:iniciar|inicie|comece|comecar|crie|criar|novo|nova) (?:uma? )?(?:novo |nova )?(?:percurso|simulacao|demonstracao)\b/.test(
      phrase,
    )
  ) {
    if (!write("scenario")) return denied();
    if (
      !/^(?:iniciar|inicie|comece|comecar|crie|criar|novo|nova) (?:uma? )?(?:novo |nova )?(?:percurso|simulacao|demonstracao)(?: padrao| com (?:atraso(?: na entrega)?|recusa fiscal|rejeicao|divergencia|erro fiscal))?$/.test(
        phrase,
      )
    )
      return guide(
        "scenario",
        "Escolha um percurso padrão, com atraso ou com recusa fiscal.",
      );
    const variant = /atraso/.test(phrase)
      ? "delay"
      : /recusa|rejeicao|divergencia|erro fiscal/.test(phrase)
        ? "retry"
        : "standard";
    return prepare(
      "scenario",
      "start",
      { variant },
      "Iniciar simulação " +
        {
          standard: "padrão",
          retry: "com recusa fiscal",
          delay: "com atraso na entrega",
        }[variant] +
        " · Horizonte Distribuição, 4 × COL-100",
    );
  }
  if (
    /^(?:avancar|avance|continuar|continue|prosseguir|retomar|abrir|abra) (?:o )?percurso\b/.test(
      phrase,
    )
  ) {
    if (!can("scenario")) return denied();
    const id = Number(
      phrase.match(
        /^(?:avancar|avance|continuar|continue|prosseguir|retomar|abrir|abra) (?:o )?percurso\s*#?(\d{1,9})$/,
      )?.[1],
    );
    if (!id)
      return guide(
        "scenario",
        "Escolha um percurso e informe o número para continuar.",
      );
    const run = db
      .prepare("SELECT next,version,orderId FROM scenario_runs WHERE id=?")
      .get(id);
    if (!run) return guide("scenario", "Percurso não encontrado.");
    if (!run.next || /^abr/.test(phrase))
      return answer(
        run.next
          ? "Próxima ação · " + stepName[run.next as Step]
          : "Percurso concluído.",
        [journey(id)],
      );
    return prepare(
      "scenario",
      "advance",
      { id, version: run.version },
      stepName[run.next as Step] +
        " · Percurso " +
        id +
        (run.orderId ? " · " + orderNo(Number(run.orderId)) : ""),
      journey(id),
    );
  }
  if (
    /^(?:criar|crie|cria|novo|registrar|registre) (?:um )?(?:novo )?pedido\b/.test(
      phrase,
    )
  ) {
    const area = /agrupado/.test(main) ? "batches" : "sales";
    if (!write("sales")) return denied();
    const [customer, city, ...items] = tail.split(",").map((s) => s.trim());
    if (
      !/^(?:criar|crie|cria|novo|registrar|registre) (?:um )?(?:novo )?pedido(?: agrupado)?$/.test(
        main,
      ) ||
      !customer ||
      !city ||
      customer.length < 2 ||
      city.length < 2 ||
      customer.length > 120 ||
      city.length > 120 ||
      items.length < 1 ||
      items.length > 20 ||
      (area === "batches" && items.length === 1)
    )
      return guide(
        area,
        "Use “Criar pedido: cliente, cidade, 2 COL-100”. Para agrupar produtos, acrescente os itens separados por vírgula.",
      );
    const lines = [],
      details = [];
    for (const item of items) {
      const m = item.match(/^(\d{1,5})\s+(?:x\s+)?([a-z0-9._-]+)$/i);
      if (!m || +m[1] < 1 || +m[1] > 10000)
        return guide(
          area,
          "Indique de 1 a 10.000 unidades e o código de cada produto.",
        );
      const p = db
        .prepare("SELECT id,sku,cents FROM products WHERE sku=?")
        .get(m[2].toUpperCase());
      if (!p) return guide(area, "Confira o código do produto " + m[2] + ".");
      lines.push({ qty: +m[1], productId: p.id });
      details.push(
        m[1] + " × " + p.sku + " · " + money(Number(p.cents) * +m[1]),
      );
    }
    return prepare(
      lines.length > 1 ? "batches" : "sales",
      "create",
      { customer, city, ...(lines.length === 1 ? lines[0] : { lines }) },
      "Criar pedido · " + customer + " · " + city + " · " + details.join(", "),
    );
  }
  if (
    /^(?:registrar entrada|registre entrada|receber|receba|dar entrada)\b/.test(
      phrase,
    )
  ) {
    if (!write("wms")) return denied();
    const m = main.match(
      /^(?:registrar entrada|registre entrada|receber|receba|dar entrada) (?:de )?(\d{1,7}) (?:unidades? de )?([a-z0-9._-]+)$/,
    );
    if (!m || !+m[1] || +m[1] > 1000000 || !tail || tail.length > 160)
      return guide(
        "wms",
        "Informe quantidade, código e origem, como “Receber 5 COL-100: reposição do depósito”.",
      );
    const p = db
      .prepare("SELECT id,sku,version FROM products WHERE sku=?")
      .get(m[2].toUpperCase());
    if (!p) return guide("wms", "Código não encontrado no estoque.");
    return prepare(
      "wms",
      "receive",
      { id: p.id, version: p.version, qty: +m[1], note: tail },
      "Receber " + m[1] + " × " + p.sku + " · " + tail,
    );
  }
  if (/^(?:cadastre|cadastrar|criar|crie|novo) (?:um )?produto$/.test(main)) {
    if (!write("wms")) return denied();
    const values = tail.split(";").map((v) => v.trim());
    const [sku, name, location, price, stock] = values;
    if (
      values.length !== 5 ||
      !/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(sku) ||
      !name ||
      name.length > 100 ||
      !location ||
      location.length > 50 ||
      !/^\d{1,6},\d{2}$/.test(price) ||
      !Number(price.replace(",", "")) ||
      !/^\d{1,7}$/.test(stock) ||
      +stock > 1000000
    )
      return guide(
        "wms",
        "Use ponto e vírgula entre os campos. Exemplo “Cadastrar produto: LEI-451; Leitor óptico; B-02; 178,50; 12”.",
      );
    const cents = Number(price.replace(",", ""));
    if (db.prepare("SELECT 1 FROM products WHERE sku=?").get(sku.toUpperCase()))
      return guide(
        "wms",
        "Esse código já existe. Para repor o saldo, use Receber.",
      );
    return prepare(
      "wms",
      "create",
      { sku: sku.toUpperCase(), name, location, cents, qty: +stock },
      "Cadastrar " +
        sku.toUpperCase() +
        " · " +
        name +
        " · " +
        location +
        " · " +
        money(cents) +
        " por unidade · saldo inicial " +
        stock,
    );
  }
  if (/^mapear\b/.test(phrase)) {
    if (!write("lab")) return denied();
    const m = phrase.match(
      /^mapear pv-(\d{1,9}) empresa ([a-z0-9]{1,8}) filial ([a-z0-9]{1,8}) cliente ([a-z0-9]{1,8}) loja ([a-z0-9]{1,8}) produto ([a-z0-9._-]{1,30})$/,
    );
    if (!m || !Number(m[1]))
      return guide(
        "lab",
        "Indique todos os códigos. Exemplo “Mapear PV-00001 empresa 01 filial 01 cliente C001 loja 01 produto P100”.",
      );
    const [, pv, company, branch, client, store, product] = m.map((v) =>
        v.toUpperCase(),
      ),
      id = Number(pv);
    const row = lab
      .read(db, actor, "list", { company, branch, q: orderNo(id) })
      .items.find((o) => o.id === id);
    if (!row || row.status === "cancelled")
      return guide("lab", "Pedido indisponível para mapeamento.");
    return (
      active(id) ??
      prepare(
        "lab",
        "map",
        {
          company,
          branch,
          id,
          version: row.version,
          customerVersion: row.customerVersion,
          skuVersion: row.skuVersion,
          client,
          store,
          product,
        },
        "Atualizar mapeamento compartilhado do " +
          orderNo(id) +
          " · empresa " +
          company +
          " · filial " +
          branch +
          " · " +
          row.customer +
          " como " +
          client +
          " · loja " +
          store +
          " · " +
          row.sku +
          " como " +
          product,
        open("lab", id),
      )
    );
  }
  const file = phrase
    .match(
      /^(?:importe|importar|anexar|abrir importacao de) (?:o |um )?(?:arquivo |csv |json )?(?:do |de )?(xml|crm|enterprise|help ?desk)$/,
    )?.[1]
    ?.replace(" ", "");
  if (
    file === "xml" ||
    file === "crm" ||
    file === "enterprise" ||
    file === "helpdesk"
  ) {
    const area = file === "xml" ? "fiscal" : file === "crm" ? "sales" : "bi";
    if (!write(area) || (area === "bi" && actor.role !== "admin"))
      return denied();
    return {
      answer: "Confira o arquivo e a prévia na tela de importação.",
      links: [{ area, source: file, label: "Selecionar arquivo" }],
      show: true,
    };
  }
  const report = phrase.match(
    /^(?:exportar|baixar|gerar) (?:o )?(?:relatorio|indicadores|csv)(?: (?:em csv|de vendas|do intelligence))?(?: (?:dos ultimos |de )?(1|7|30) dias?)?$/,
  );
  if (report) {
    if (!can("bi")) return denied();
    const days = Number(report[1] || 7);
    return answer("Indicadores de vendas, logística, estoque e financeiro.", [
      {
        label: "Baixar CSV · " + days + (days === 1 ? " dia" : " dias"),
        area: "bi",
        days,
      },
      open("bi"),
    ]);
  }
  const refs = [...main.matchAll(/\b(?:pv|pedido)\s*[-#]?\s*(\d{1,9})\b/g)];
  const ref = Number(refs[0]?.[1]);
  const current =
    /\b(?:(?:este|esse|deste|desse|neste|nesse) pedido|pedido (?:atual|selecionado))\b/.test(
      main,
    );
  const id = ref || (current && !/\d/.test(main) ? context : undefined);
  if (
    /^(?:vincular|vincule|conferir|confira|encaminhar|encaminhe) (?:a )?(?:nota|nf-?e)\b/.test(
      main,
    )
  ) {
    if (!write("fiscal")) return denied();
    const number = main.match(
      /\b(?:nota(?: fiscal)?|nf-?e)\s*#?(\d{1,9})\b/,
    )?.[1];
    if (
      !number ||
      !/^(?:vincular|vincule|conferir|confira|encaminhar|encaminhe) (?:a )?(?:nota(?: fiscal)?|nf-?e)\s*#?\d{1,9}(?: (?:ao |do )?(?:pedido |pv[-# ]?)\d{1,9}| para revisao)?$/.test(
        main,
      )
    )
      return guide(
        "fiscal",
        "Informe o número da nota para conferir o documento.",
      );
    const notes = db
      .prepare(
        "SELECT id,version,orderId,issuer,status,issues FROM fiscal_notes WHERE number=? LIMIT 2",
      )
      .all(number);
    if (notes.length !== 1)
      return guide(
        "fiscal",
        notes.length
          ? "Há mais de uma nota com esse número. Escolha a série e o emissor."
          : "Nota não encontrada.",
      );
    const n = notes[0],
      action = main.startsWith("vinc")
        ? "link"
        : main.startsWith("enc")
          ? "escalate"
          : "check";
    const pv = action === "link" ? id : Number(n.orderId);
    if (n.status === "checked")
      return guide(
        "fiscal",
        "A conferência já foi encerrada.",
        Number(n.orderId),
      );
    if (
      refs.length > 1 ||
      (action === "link" && !pv) ||
      (action !== "link" && id && id !== pv) ||
      (pv && !db.prepare("SELECT 1 FROM orders WHERE id=?").get(pv))
    )
      return guide("fiscal", "Confira o número do pedido e o vínculo da nota.");
    if (action === "check" && n.issues !== "[]")
      return guide(
        "fiscal",
        "Há divergências na nota. Reavalie o vínculo ou encaminhe para revisão.",
        pv,
      );
    if (!tail && (action === "escalate" || !pv))
      return guide(
        "fiscal",
        "Inclua a justificativa depois de dois pontos.",
        pv,
      );
    return (
      active(pv || 0, Number(n.id)) ??
      prepare(
        "fiscal",
        "review",
        {
          id: n.id,
          version: n.version,
          action,
          reason: tail,
          ...(action === "link" ? { orderId: pv } : {}),
        },
        {
          link: "Vincular",
          escalate: "Encaminhar para revisão",
          check: "Registrar conferência",
        }[action] +
          " · NF-e " +
          number +
          " · " +
          n.issuer +
          (pv ? " · " + orderNo(pv) : "") +
          (tail ? " · " + tail : ""),
        open("fiscal", pv),
      )
    );
  }

  const cmd = change.find(([pattern]) => pattern.test(main));
  if (cmd) {
    const [prefix, area, route, verb, required] = cmd;
    if (!write(area) || (route === "return" && !write("tms"))) return denied();
    const target = main
      .replace(prefix, "")
      .trim()
      .replace(/\b(?:pv|pedido)\s*[-#]?\s*\d{1,9}\b/, "@")
      .replace(
        /\b(?:(?:este|esse|deste|desse|neste|nesse) pedido|pedido (?:atual|selecionado))\b/,
        "@",
      )
      .replace(
        /^(?:(?:o |a )?estoque (?:de |do |para )?|do |para |no |de |da )?/,
        "",
      )
      .replace(/^(?:o |pedido )+/, "");
    const clear =
      route === "simulate"
        ? /^(?:(?:no )?(?:protheus(?: lab)?|lab) )?@(?: (?:no )?(?:protheus(?: lab)?|lab))?(?: empresa [a-z0-9]{1,8} filial [a-z0-9]{1,8})?$/.test(
            target,
          )
        : route === "ship"
          ? /^@(?: via | transportadora |$)/.test(target)
          : route === "return"
            ? /^\d+ (?:unidades? )?(?:do |de )?@$/.test(target)
            : target === "@";
    if (!clear || (tail && !["return", "event", "deliver"].includes(route)))
      return guide(
        area,
        "Peça uma única ação e indique o número de um pedido. Para usar a seleção da tela, escreva “este pedido”.",
      );
    if (!id || refs.length > 1)
      return guide(area, "Indique um único pedido pelo número, como PV-00001.");
    const row = db
      .prepare(
        "SELECT o.version,o.status,o.qty,o.customer,p.sku,p.stock-p.reserved available FROM orders o JOIN products p ON p.id=o.productId WHERE o.id=?",
      )
      .get(id);
    if (!row) return guide(area, "Pedido não encontrado.");
    const locked = active(id);
    if (locked) return locked;
    if (required && required !== row.status)
      return guide(
        area,
        orderNo(id) +
          " · " +
          stageName[row.status as Order["status"]] +
          ". A ação exige o estado “" +
          stageName[required] +
          "”.",
        id,
      );
    const body: Record<string, unknown> = { id, version: row.version };
    let label =
      verb +
      " · " +
      orderNo(id) +
      " · " +
      row.customer +
      " · " +
      row.qty +
      " × " +
      row.sku;
    if (route === "reserve" && Number(row.available) < Number(row.qty))
      return guide(
        area,
        "Saldo insuficiente. Há " + row.available + " unidades disponíveis.",
        id,
      );
    if (
      route === "cancel" &&
      db.prepare("SELECT 1 FROM sales_outbox WHERE orderId=?").get(id)
    )
      return guide(area, "Esse pedido já foi encaminhado para envio.", id);
    if (route === "simulate") {
      const company = main
        .match(/\bempresa ([a-z0-9]{1,8})\b/)?.[1]
        ?.toUpperCase();
      const branch = main
        .match(/\bfilial ([a-z0-9]{1,8})\b/)?.[1]
        ?.toUpperCase();
      if (/\b(empresa|filial)\b/.test(main) && (!company || !branch))
        return guide(area, "Indique os códigos da empresa e da filial.", id);
      const scope = { company: company || "01", branch: branch || "01" };
      const item = lab
        .read(db, actor, "list", { ...scope, q: orderNo(id) })
        .items.find((o) => o.id === id);
      if (!item || item.issues.length)
        return guide(
          area,
          item?.issues.join(" ") || "Confira o mapeamento no laboratório.",
          id,
        );
      if (item.receipt)
        return guide(area, "Já existe um recibo para esse pedido.", id);
      Object.assign(body, scope, {
        customerVersion: item.customerVersion,
        skuVersion: item.skuVersion,
      });
      label += " · Empresa " + scope.company + " · Filial " + scope.branch;
    } else if (route === "ship") {
      const m = raw.match(
        /(?:via|transportadora) ([^,]{1,90}),?\s+rastreio ([a-z0-9][a-z0-9._-]{0,47}),?\s+(?:prazo |em )?(?:de )?(\d{1,2}) dias?[.!?]*$/i,
      );
      if (!m || +m[3] < 1 || +m[3] > 90)
        return guide(
          area,
          "Complete com a transportadora, código e prazo. Exemplo “Despachar " +
            orderNo(id) +
            " via Expresso, rastreio BR-82, prazo 2 dias”.",
          id,
        );
      Object.assign(body, {
        carrier: m[1],
        tracking: m[2].toUpperCase(),
        days: +m[3],
      });
      label += " · " + m[1] + " · " + m[2] + " · " + m[3] + " dia(s)";
    } else if (route === "deliver") {
      if (
        tail.length < 5 ||
        /\b(nao|sem|recus\w*|pendente|ausente|falha|extravi\w*|indisponivel)\b/.test(
          fold(tail),
        )
      )
        return guide(
          area,
          "Acrescente o comprovante depois de dois pontos. Use apenas uma entrega já verificada.",
          id,
        );
      body.proof = tail;
      label += " · " + tail;
    } else if (route === "event") {
      if (!tail)
        return guide(area, "Descreva o evento depois de dois pontos.", id);
      body.kind = /progresso|atualizacao/.test(main) ? "progress" : "incident";
      body.note = tail;
      label +=
        (body.kind === "progress"
          ? " · Progresso · "
          : " · Ocorrência com tarefa · ") + tail;
    } else if (route === "return") {
      const qty = Number(
        main.match(/(?:devolver|devolva|devolucao de) (\d+) /)?.[1],
      );
      const group = db
        .prepare(
          "SELECT l.batchId,coalesce(sum(r.qty),0) returned FROM batch_lines l LEFT JOIN batch_returns r ON r.orderId=l.orderId WHERE l.orderId=? GROUP BY l.batchId",
        )
        .get(id);
      if (
        !group ||
        !qty ||
        qty > Number(row.qty) - Number(group.returned) ||
        tail.length < 5
      )
        return guide(
          area,
          "Confira a parcela e o saldo para devolução. Exemplo “Devolver 1 do " +
            orderNo(id) +
            ": embalagem avariada”.",
          id,
        );
      Object.assign(body, { qty, reason: tail });
      label =
        "Devolver " +
        qty +
        " × " +
        row.sku +
        " · " +
        orderNo(id) +
        " · " +
        tail;
    }
    return prepare(area, route, body, label, open(area, id));
  }

  if (
    /^(?:importe|importar|anexar|enviar|cadastrar|cadastre|mapear|exportar|baixar|gerar)\b/.test(
      phrase,
    )
  ) {
    const area = /xml|nota|fiscal/.test(phrase)
      ? "fiscal"
      : /enterprise|help desk|indicad|relatorio/.test(phrase)
        ? "bi"
        : /crm|connect/.test(phrase)
          ? "sales"
          : identify(phrase);
    if (!area) return;
    if (!can(area)) return denied();
    const hint: Partial<Record<Area, string>> = {
      fiscal: "Selecione o XML e confira os dados da prévia antes de importar.",
      sales:
        "Abra o pedido para conferir o envio. Para carregar empresas, escolha o CSV do CRM.",
      bi: "Escolha o período para exportar ou selecione o arquivo de origem para atualizar os indicadores.",
      wms: "Informe código, nome, endereço, valor unitário e saldo inicial no cadastro de produtos.",
      lab: "Confira a empresa e a filial e vincule os códigos do cliente, da loja e do produto.",
    };
    return guide(
      area,
      hint[area] || "Complete os dados na tela de origem.",
      id,
    );
  }
  const nav =
    /^(?:abrir|abra|abre|ir para|va para|leve-me|me leve|me leva|acessar|acesse|onde fica|mostrar o painel|mostre o painel|quero ver)\b/.test(
      phrase,
    );
  if (
    nav &&
    /\b(connect|enterprise|crm|help ?desk)\b/.test(phrase) &&
    can("scenario") &&
    !id
  )
    return guide(
      "scenario",
      "Selecione o produto no mapa do ecossistema para ver seu papel e a simulação de funcionamento.",
    );
  if (
    nav &&
    (/\b(?:nf-?e|nota|grupo)\s*#?\d/.test(phrase) ||
      /\b(?:ag|hd|exp|rte)-\d+/.test(phrase))
  )
    return;
  if (nav || current || /^(?:pv|pedido)\s*[-#]?\s*\d+$/.test(phrase)) {
    const area =
      identify(
        phrase.replace(
          /\bpedido\s*[-#]?\s*\d+\b|(?:(?:este|esse|deste|desse|neste|nesse) pedido|pedido (?:atual|selecionado))\b/,
          "",
        ),
      ) || "hub";
    if (!can(area)) return denied();
    if (id) {
      const row = db
        .prepare("SELECT customer,status FROM orders WHERE id=?")
        .get(id);
      if (!row) return guide(area, "Pedido não encontrado.");
      return {
        show: nav,
        ...answer(
          orderNo(id) +
            " · " +
            row.customer +
            " · " +
            stageName[row.status as Order["status"]],
          [open(area, id), ...(area === "hub" ? [] : [open("hub", id)])],
        ),
      };
    }
    if (current) return guide(area, "Escolha um pedido ou informe o número.");
    if (
      identify(phrase) &&
      !/\bcliente |pedidos? (?:do|da|de) |percurso \d/.test(phrase)
    )
      return {
        show: true,
        ...guide(area, "Abra " + areaName[area] + " para continuar."),
      };
  }
  return undefined;
}
