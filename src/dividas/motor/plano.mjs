/* =====================================================================
   Sair das Dívidas · plano de pagamento (regras, sem tela)

   Dado um valor fixo por mês para as dívidas, simula mês a mês:
     1. cada dívida recebe os juros do mês sobre o saldo;
     2. todas recebem o mínimo combinado (parcela, ou os juros no "só juros");
     3. o que sobra do valor mensal vai inteiro para a primeira da fila;
        quando ela acaba, o dinheiro passa para a próxima.
   A fila depende da estratégia:
     avalanche    → maiores juros primeiro (paga menos juros no total)
     bola_de_neve → menores saldos primeiro (quita dívidas mais cedo)
     manual       → a ordem escolhida pela pessoa
   Com "terceirosPrimeiro", dívidas em nome de outras pessoas passam à frente.

   Juros que não foram pagos no mês:
     dívida com pessoa → ficam anotados à parte e não rendem juros (juros simples);
     demais            → entram no saldo (juros sobre juros). Continuam contados como juros:
                         quando o saldo é pago, essa parte aparece em "juros", não em "principal".
   Valores em centavos. Funções puras.
   ===================================================================== */
import { porTaxa, somar } from "./dinheiro.mjs";
import { ativa } from "./dividas.mjs";

export const ESTRATEGIAS = [
  { id: "avalanche", nome: "Maiores juros primeiro", dica: "Ataca primeiro a dívida com os juros mais altos. É o caminho que paga menos juros no total." },
  { id: "bola_de_neve", nome: "Menores dívidas primeiro", dica: "Quita primeiro as dívidas pequenas. Você vê resultado mais cedo e libera parcelas." },
  { id: "manual", nome: "Minha ordem", dica: "Você escolhe a ordem, por exemplo para pagar primeiro quem está cobrando mais." },
];
export const MAX_MESES = 600;

const pad = (n) => String(n).padStart(2, "0");
const somaMes = (mes, n) => { const [y, m] = mes.split("-").map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };

/** O mínimo combinado de uma dívida em um mês, dado o que ela deve e os juros daquele mês. */
function minimoDoMes(d, jurosMes, devido) {
  const combinado = d.forma === "parcela_fixa" ? d.parcelaCent || 0 : d.forma === "so_juros" ? (d.parcelaCent > 0 ? d.parcelaCent : jurosMes) : 0;
  return Math.min(combinado, devido);
}

/** A fila de prioridade (ids), do primeiro ao último a receber o dinheiro que sobra. */
export function ordemDePrioridade(dividas, { estrategia = "avalanche", ordem = [], terceirosPrimeiro = false } = {}) {
  const lista = (dividas || []).filter(ativa);
  const pos = (id) => { const i = ordem.indexOf(id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  const criterio = estrategia === "bola_de_neve" ? (a, b) => a.saldoCent - b.saldoCent || b.taxaMes - a.taxaMes
    : estrategia === "manual" ? (a, b) => pos(a.id) - pos(b.id)
    : (a, b) => b.taxaMes - a.taxaMes || a.saldoCent - b.saldoCent;
  const grupo = (d) => (terceirosPrimeiro && d.titular === "outro" ? 0 : 1);
  return [...lista].sort((a, b) => grupo(a) - grupo(b) || criterio(a, b) || a.credor.localeCompare(b.credor)).map((d) => d.id);
}

/** Soma dos mínimos combinados no primeiro mês: abaixo disso o plano não cumpre o combinado. */
export function minimoMensal(dividas) {
  return somar((dividas || []).filter(ativa).map((d) => { const j = porTaxa(d.saldoCent, d.taxaMes || 0); return minimoDoMes(d, j, d.saldoCent + j); }));
}

/** Simula o plano. mesInicial = AAAA-MM do primeiro pagamento.
    Devolve { viavel, motivo, minimoCent, meses[], totalMeses, mesFinal, jurosCent, pagoCent, quitacoes[] }.
    motivo: "sem_dividas" | "sem_valor" | "abaixo_do_minimo" | "nao_termina" */
export function simularPlano(dividas, { orcamentoCent = 0, estrategia = "avalanche", ordem = [], terceirosPrimeiro = false, mesInicial } = {}) {
  const abertas = (dividas || []).filter(ativa);
  const minimoCent = minimoMensal(abertas);
  const base = { viavel: false, motivo: null, minimoCent, meses: [], totalMeses: 0, mesFinal: null, jurosCent: 0, pagoCent: 0, quitacoes: [] };
  if (!abertas.length) return { ...base, viavel: true, motivo: "sem_dividas" };
  const orcamento = Math.round(Number(orcamentoCent)) || 0;
  if (orcamento <= 0) return { ...base, motivo: "sem_valor" };
  if (orcamento < minimoCent) return { ...base, motivo: "abaixo_do_minimo" };

  const fila = ordemDePrioridade(abertas, { estrategia, ordem, terceirosPrimeiro });
  /* saldo: o que deve (inclui juros já somados) · juros: juros do mês ainda não pagos · cap: juros somados ao saldo */
  const est = new Map(abertas.map((d) => [d.id, { d, saldo: d.saldoCent, juros: 0, cap: 0 }]));
  const devido = (e) => e.saldo + e.juros;
  const pagar = (e, valor, linha) => {
    const v = Math.min(valor, devido(e));
    const emJuros = Math.min(v, e.juros);
    const noSaldo = v - emJuros;
    const doCap = Math.min(noSaldo, e.cap);
    e.juros -= emJuros; e.saldo -= noSaldo; e.cap -= doCap;
    linha.pagoCent += v; linha.jurosCent += emJuros + doCap; linha.principalCent += noSaldo - doCap;
    return v;
  };

  const meses = [], quitacoes = [];
  let jurosTotal = 0, pagoTotal = 0;
  for (let n = 0; n < MAX_MESES; n++) {
    const mes = mesInicial ? somaMes(mesInicial, n) : null;
    const linhas = new Map();
    let resta = orcamento;
    /* 1. juros do mês e mínimos */
    for (const id of fila) {
      const e = est.get(id);
      if (devido(e) <= 0) continue;
      const j = porTaxa(e.saldo, e.d.taxaMes || 0);
      e.juros += j;
      const linha = { id, credor: e.d.credor, pagoCent: 0, jurosCent: 0, principalCent: 0, saldoCent: 0 };
      linhas.set(id, linha);
      resta -= pagar(e, Math.min(minimoDoMes(e.d, j, devido(e)), Math.max(0, resta)), linha);
    }
    /* 2. o que sobra segue a fila */
    for (const id of fila) {
      if (resta <= 0) break;
      const e = est.get(id);
      if (!linhas.has(id) || devido(e) <= 0) continue;
      resta -= pagar(e, resta, linhas.get(id));
    }
    /* 3. fecha o mês: juros não pagos entram no saldo, menos nas dívidas com pessoas */
    const quitadasNoMes = [];
    for (const [id, linha] of linhas) {
      const e = est.get(id);
      if (e.juros > 0 && e.d.tipo !== "pessoa") { e.saldo += e.juros; e.cap += e.juros; e.juros = 0; }
      linha.saldoCent = devido(e);
      if (linha.saldoCent === 0) { quitadasNoMes.push(e.d.credor); quitacoes.push({ id, credor: e.d.credor, mes, numero: n + 1 }); }
    }
    const lista = [...linhas.values()];
    const linhaMes = { numero: n + 1, mes, pagoCent: somar(lista.map((l) => l.pagoCent)), jurosCent: somar(lista.map((l) => l.jurosCent)), principalCent: somar(lista.map((l) => l.principalCent)), saldoCent: somar([...est.values()].map(devido)), quitadas: quitadasNoMes, linhas: lista };
    meses.push(linhaMes);
    jurosTotal += linhaMes.jurosCent; pagoTotal += linhaMes.pagoCent;
    if (linhaMes.saldoCent === 0) {
      return { viavel: true, motivo: null, minimoCent, meses, totalMeses: n + 1, mesFinal: mes, jurosCent: jurosTotal, pagoCent: pagoTotal, quitacoes };
    }
  }
  return { ...base, motivo: "nao_termina" };
}

/** Diferença entre dois planos viáveis: positivo = B é melhor (termina antes / paga menos juros). */
export function compararPlanos(a, b) {
  if (!a || !b || !a.viavel || !b.viavel || !a.totalMeses || !b.totalMeses) return null;
  return { meses: a.totalMeses - b.totalMeses, jurosCent: a.jurosCent - b.jurosCent, pagoCent: a.pagoCent - b.pagoCent };
}
