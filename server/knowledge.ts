import { allowed, areaName, type Actor, type Area } from "../shared.ts";
import type { Plan } from "./operator.ts";

// Trechos editoriais curtos, indexados localmente e limitados ao perfil.
const library: [Area, string, string, string][] = [
  [
    "hub",
    "assistente.md",
    "tarefas tarefa assistente trabalho segundo plano execucoes historico",
    "Peça uma tarefa indicando a área e o título. Revise a proposta e confirme. Em Execuções, abra o resultado da operação. Na versão web, mantenha a aba aberta.",
  ],
  [
    "hub",
    "assistente-v1.md",
    "riscos risco diagnostico anomalias pendencias relatorio",
    "Peça um relatório de riscos. Confira as referências e a área responsável antes de solicitar a criação das tarefas. Os resultados respeitam seu perfil.",
  ],
  [
    "sales",
    "assistente.md",
    "venda vendas criar pedido cliente pedidos",
    "Em Pedidos, indique cliente, cidade, produto e quantidade. Para usar o assistente, peça “Criar pedido: Horizonte, Salvador, 4 COL-100” e confira o valor antes de confirmar.",
  ],
  [
    "lab",
    "protheus-v1.md",
    "advpl tlpp protheus inspetor dicionario mapeamento sc5 sc6 recibo json",
    "Prepare o pedido no Protheus Lab, confira empresa e filial e exporte o JSON. Importe o arquivo no inspetor para comparar cliente e loja no cabeçalho SC5 e os dados do item SC6.",
  ],
  [
    "batches",
    "batches.md",
    "devolver devolucao devolucoes parcial parciais parcelas agrupado agrupados",
    "Abra o pedido agrupado e selecione a parcela entregue. Confira o saldo que ainda pode retornar, informe quantidade e motivo. Compare os valores bruto e líquido.",
  ],
  [
    "fiscal",
    "fiscal.md",
    "nfe nf nota fiscal xml notas divergencia",
    "Escolha o XML na área Fiscal. Compare os dados com o pedido antes de revisar. Uma divergência exige conferência da quantidade, produto e valor. A simulação não transmite documentos fiscais.",
  ],
  [
    "tms",
    "logistica.md",
    "transporte rastreio remessa atraso atrasos entrega entregas ocorrencia despacho",
    "Em Logística, abra a remessa e confira prazo, rastreio e ocorrências. Registre o comprovante apenas ao confirmar a entrega.",
  ],
  [
    "wms",
    "assistente.md",
    "reservar reserva estoque armazem warehouse separar separacao produto saldo",
    "Confira o saldo disponível no Warehouse. Reserve o pedido confirmado, separe os itens e então faça o despacho em Logística. A reserva preserva as unidades para esse pedido.",
  ],
  [
    "bi",
    "bi.md",
    "indicadores faturamento financeiro intelligence receita painel",
    "Escolha o período no Intelligence. Compare vendas, devoluções e valor líquido. A criação de um pedido por si só não comprova recebimento.",
  ],
  [
    "ops",
    "recovery.md",
    "backup restauracao restaurar copia recuperacao",
    "Restaure a cópia em diretório separado, confira a integridade e os totais e ensaie o retorno antes de substituir o ambiente principal.",
  ],
  [
    "industry",
    "arquitetura-v1.md",
    "fabrica producao mrp pcp materiais producao industria qualidade",
    "Confira as necessidades de materiais na Indústria. O produto fabricado entra no estoque após a aprovação de qualidade.",
  ],
  [
    "exchange",
    "arquitetura-v1.md",
    "eai mensagem duplicacao duplicata reprocessar confirmacao perdida recibos fila",
    "Confira o recibo e recupere a confirmação usando a mesma chave. O destino simulado reconhece a repetição e evita outro lançamento.",
  ],
  [
    "exchange",
    "arquitetura-v1.md",
    "flow alçada compras compra aprovacao aprovar fluig gestor",
    "Vendas solicita a compra. A gestão decide primeiro e o financeiro confirma valores acima de R$ 5.000. A aprovação final gera uma mensagem na mesma transação.",
  ],
  [
    "scenario",
    "cenario.md",
    "percurso ecossistema recusa simulacao caixa",
    "Escolha Recusa da nota fiscal no Ecossistema. Compare as quatro unidades do pedido com as cinco da nota. Corrija a quantidade para liberar a expedição e acompanhar o recebimento.",
  ],
];
function tokens(text: string) {
  return new Set(
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 1),
  );
}
const corpus = library.map(([area, source, terms, excerpt]) => ({
  area,
  source,
  excerpt,
  terms: tokens(terms),
}));
export function retrieve(
  actor: Actor,
  text: string,
  simulation: boolean,
): Plan {
  const q = tokens(text);
  const matches = corpus
    .filter(
      (doc) =>
        allowed(actor.role, doc.area) &&
        (simulation || doc.area !== "scenario"),
    )
    .map((doc) => ({
      ...doc,
      score: [...q].reduce((s, w) => s + (doc.terms.has(w) ? 1 : 0), 0),
    }))
    .filter((doc) => doc.score)
    .sort((a, b) => b.score - a.score);
  const best = matches[0];
  if (!best)
    return {
      answer:
        "Não encontrei um guia disponível para esse assunto. Informe uma área ou um processo.",
      links: [],
    };
  return {
    answer: best.excerpt + " Fonte · docs/" + best.source,
    links: [{ area: best.area, label: "Abrir " + areaName[best.area] }],
    choices:
      best.source === "assistente-v1.md" ? ["Relatório de riscos"] : undefined,
  };
}
