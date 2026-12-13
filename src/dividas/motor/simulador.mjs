/* =====================================================================
   Sair das Dívidas · simulador "E se…?" (regras, sem tela)

   Compara o plano de hoje com o mesmo plano depois de uma mudança:
     congelar         → os juros de uma dívida (ou de todas) param
     acordo_vista     → a dívida é quitada por um valor menor, pago à parte
     acordo_parcelado → a dívida vira um acordo: valor total, nº de parcelas, juros do acordo
     alongar          → a parcela fica menor (e, se informado, os juros mudam)
     renda_extra      → um valor a mais por mês e/ou um valor único aplicado já no início
   O valor por mês e a estratégia vêm do plano de pagamento.
   Valores em centavos. Funções puras.
   ===================================================================== */
import { ativa } from "./dividas.mjs";
import { simularPlano, minimoMensal, ordemDePrioridade } from "./plano.mjs";

export const CENARIOS = [
  { id: "congelar", emoji: "🧊", nome: "Juros congelados", dica: "E se o credor parasse de cobrar juros?" },
  { id: "acordo_vista", emoji: "🤝", nome: "Acordo à vista", dica: "E se eu quitasse com desconto, pagando de uma vez?" },
  { id: "acordo_parcelado", emoji: "📝", nome: "Acordo parcelado", dica: "E se eu fechasse um acordo em parcelas?" },
  { id: "alongar", emoji: "📏", nome: "Parcela menor", dica: "E se eu alongasse a dívida para pagar menos por mês?" },
  { id: "renda_extra", emoji: "💰", nome: "Dinheiro extra", dica: "E se eu tivesse um valor a mais por mês ou uma entrada única?" },
];

const inteiro = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);
const naoNeg = (v) => Math.max(0, inteiro(v) || 0);

/** Confere os dados de um cenário. Devolve { campo: "mensagem" }; vazio = tudo certo. */
export function validarCenario(dividas, c) {
  const e = {};
  if (!CENARIOS.some((x) => x.id === c.tipo)) return { tipo: "Escolha o que simular." };
  if (c.tipo === "renda_extra") {
    if (!(naoNeg(c.mensalCent) > 0 || naoNeg(c.unicaCent) > 0)) e.mensalCent = "Informe um valor por mês ou um valor único.";
    return e;
  }
  const d = (dividas || []).filter(ativa).find((x) => x.id === c.dividaId);
  if (!d && !(c.tipo === "congelar" && c.dividaId === "*")) return { dividaId: "Escolha a dívida." };
  if (c.tipo === "acordo_vista" || c.tipo === "acordo_parcelado") {
    const v = inteiro(c.valorCent);
    if (Number.isNaN(v) || v <= 0) e.valorCent = "Informe o valor do acordo.";
    else if (v > d.saldoCent) e.valorCent = "O acordo não pode ser maior do que você deve hoje.";
  }
  if (c.tipo === "acordo_parcelado") {
    const n = inteiro(c.parcelas);
    if (Number.isNaN(n) || n < 1 || n > 240) e.parcelas = "Número de parcelas entre 1 e 240.";
  }
  if (c.tipo === "alongar") {
    const p = inteiro(c.parcelaCent);
    if (Number.isNaN(p) || p <= 0) e.parcelaCent = "Informe a nova parcela.";
  }
  if ((c.tipo === "acordo_parcelado" || c.tipo === "alongar") && c.taxaMes != null && c.taxaMes !== "") {
    const t = inteiro(c.taxaMes);
    if (Number.isNaN(t) || t < 0 || t > 10000) e.taxaMes = "Juros inválidos.";
  }
  return e;
}

/** As dívidas e o valor por mês depois da mudança, mais o dinheiro pago à parte. */
export function aplicarCenario(dividas, c, { orcamentoCent = 0, estrategia, ordem, terceirosPrimeiro } = {}) {
  let lista = (dividas || []).filter(ativa).map((d) => ({ ...d }));
  let orcamento = naoNeg(orcamentoCent);
  let aParteCent = 0, descontoCent = 0;
  const muda = (fn) => { lista = lista.map((d) => (d.id === c.dividaId ? fn(d) : d)); };

  if (c.tipo === "congelar") lista = lista.map((d) => (c.dividaId === "*" || d.id === c.dividaId ? { ...d, taxaMes: 0 } : d));
  if (c.tipo === "acordo_vista") {
    const d = lista.find((x) => x.id === c.dividaId);
    aParteCent = naoNeg(c.valorCent);
    descontoCent = d.saldoCent - aParteCent;
    lista = lista.filter((x) => x.id !== c.dividaId);
  }
  if (c.tipo === "acordo_parcelado") {
    const d = lista.find((x) => x.id === c.dividaId);
    const valor = naoNeg(c.valorCent), n = naoNeg(c.parcelas) || 1;
    descontoCent = d.saldoCent - valor;
    muda((x) => ({ ...x, saldoCent: valor, taxaMes: naoNeg(c.taxaMes), forma: "parcela_fixa", parcelaCent: Math.ceil(valor / n), situacao: "em_acordo" }));
  }
  if (c.tipo === "alongar") {
    muda((x) => ({ ...x, forma: "parcela_fixa", parcelaCent: naoNeg(c.parcelaCent), taxaMes: c.taxaMes == null || c.taxaMes === "" ? x.taxaMes : naoNeg(c.taxaMes) }));
  }
  if (c.tipo === "renda_extra") {
    orcamento += naoNeg(c.mensalCent);
    let unica = naoNeg(c.unicaCent);
    aParteCent = unica;
    /* o valor único abate as dívidas na ordem do plano */
    for (const id of ordemDePrioridade(lista, { estrategia, ordem, terceirosPrimeiro })) {
      if (unica <= 0) break;
      const d = lista.find((x) => x.id === id);
      const usa = Math.min(unica, d.saldoCent);
      d.saldoCent -= usa; unica -= usa;
    }
    lista = lista.filter((d) => d.saldoCent > 0);
    aParteCent -= unica; /* sobra não usada */
  }

  const minimoAntesCent = minimoMensal(dividas);
  const minimoDepoisCent = minimoMensal(lista);
  const orcamentoFinal = Math.max(orcamento, minimoDepoisCent);
  return { dividas: lista, orcamentoCent: orcamentoFinal, orcamentoSubiu: orcamentoFinal > orcamento, aParteCent, descontoCent, minimoAntesCent, minimoDepoisCent };
}

/** Hoje x com a mudança. cfg = escolhas do plano { orcamentoCent, estrategia, ordem, terceirosPrimeiro }.
    economia: positivo = a mudança é melhor. Quando o plano de hoje não termina, as diferenças ficam null. */
export function simularCenario(dividas, c, cfg = {}, mesInicial) {
  const opcoes = { estrategia: cfg.estrategia || "avalanche", ordem: cfg.ordem || [], terceirosPrimeiro: !!cfg.terceirosPrimeiro };
  const orcamentoBase = Math.max(naoNeg(cfg.orcamentoCent), minimoMensal(dividas));
  const base = simularPlano(dividas, { ...opcoes, orcamentoCent: orcamentoBase, mesInicial });
  const ap = aplicarCenario(dividas, c, { ...opcoes, orcamentoCent: orcamentoBase });
  const novo = simularPlano(ap.dividas, { ...opcoes, orcamentoCent: ap.orcamentoCent, mesInicial });
  const termina = (p) => p.viavel && p.motivo !== "abaixo_do_minimo";
  const totalNovo = novo.pagoCent + ap.aParteCent;
  return {
    orcamentoBaseCent: orcamentoBase,
    base, novo, ...ap,
    totalBaseCent: termina(base) ? base.pagoCent : null,
    totalNovoCent: termina(novo) ? totalNovo : null,
    economia: termina(base) && termina(novo)
      ? { meses: base.totalMeses - novo.totalMeses, jurosCent: base.jurosCent - novo.jurosCent, totalCent: base.pagoCent - totalNovo }
      : null,
  };
}
