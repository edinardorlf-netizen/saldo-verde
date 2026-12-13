/* =====================================================================
   Sair das Dívidas · painel (regras, sem tela)

   Junta o cadastro e os pagamentos em um retrato: quanto se deve, quanto
   custa por mês, quanto isso pesa na renda, quanto já foi pago de juros
   e de principal, o progresso e a previsão de quitação.
   Funções puras, valores em centavos.
   ===================================================================== */
import { porTaxa, somar } from "./dinheiro.mjs";
import { ativa, resumo } from "./dividas.mjs";
import { totaisPagos } from "./pagamentos.mjs";

/* Faixas de peso das dívidas na renda (custo mensal ÷ renda do mês). */
export const LIMITE_ATENCAO = 30;
export const LIMITE_ALERTA = 50;
const MAX_MESES = 600;

const pad = (n) => String(n).padStart(2, "0");
const somaMes = (mes, n) => { const [y, m] = mes.split("-").map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };

/** Em quantos meses a dívida acaba, pagando todo mês o combinado.
    Juros simples do mês sobre o saldo; o que passa dos juros abate a dívida.
    Devolve { meses, jurosCent } ou { motivo }:
      "sem_plano" → não há valor mensal combinado
      "so_juros"  → o valor pago só cobre os juros (ou nem isso): a dívida não diminui */
export function previsaoDaDivida(d) {
  if (!ativa(d)) return { meses: 0, jurosCent: 0 };
  const pagaCent = d.forma === "sem_parcela" ? 0 : d.parcelaCent || 0;
  if (d.forma === "sem_parcela" || (d.forma === "parcela_fixa" && pagaCent <= 0)) return { motivo: "sem_plano" };
  let saldo = d.saldoCent, meses = 0, jurosCent = 0;
  while (saldo > 0) {
    const juros = porTaxa(saldo, d.taxaMes || 0);
    if (pagaCent <= juros || meses >= MAX_MESES) return { motivo: "so_juros" };
    jurosCent += juros;
    saldo -= Math.min(saldo, pagaCent - juros);
    meses++;
  }
  return { meses, jurosCent };
}

/** Peso do custo mensal das dívidas na renda. rendaCent ausente ou zero → "sem_renda". */
export function pesoNaRenda(custoMensalCent, rendaCent) {
  if (!(rendaCent > 0)) return { nivel: "sem_renda", pct: null };
  const pct = Math.round((custoMensalCent * 100) / rendaCent);
  return { pct, nivel: pct > LIMITE_ALERTA ? "alerta" : pct > LIMITE_ATENCAO ? "atencao" : "ok" };
}

/** O retrato completo. hoje = AAAA-MM-DD; rendaCent = renda do mês (opcional). */
export function painel(dividas, pagamentos, { rendaCent = 0, hoje } = {}) {
  const todas = dividas || [];
  const r = resumo(todas);
  const ids = new Set(todas.map((d) => d.id));
  const pagos = totaisPagos((pagamentos || []).filter((p) => ids.has(p.dividaId)));

  const inicialCent = somar(todas.map((d) => Math.max(d.saldoInicialCent || 0, d.saldoCent || 0)));
  const abatidoCent = inicialCent - somar(todas.map((d) => d.saldoCent || 0));
  const progressoPct = inicialCent > 0 ? Math.floor((abatidoCent * 100) / inicialCent) : 0;

  const abertas = todas.filter(ativa);
  const previsoes = abertas.map((d) => ({ id: d.id, credor: d.credor, ...previsaoDaDivida(d) }));
  const semFim = previsoes.filter((p) => p.motivo);
  const meses = semFim.length || !abertas.length ? null : Math.max(...previsoes.map((p) => p.meses));
  const mesAtual = String(hoje || "").slice(0, 7);

  return {
    ...r,
    pagos,
    /* os juros do mês passam do que é pago por mês: o total devido cresce */
    crescendo: r.jurosMesCent > r.custoMensalCent,
    inicialCent, abatidoCent, progressoPct,
    renda: { rendaCent: rendaCent > 0 ? rendaCent : 0, ...pesoNaRenda(r.custoMensalCent, rendaCent), jurosPct: rendaCent > 0 ? Math.round((r.jurosMesCent * 100) / rendaCent) : null },
    previsao: {
      meses,
      mes: meses != null && /^\d{4}-\d{2}$/.test(mesAtual) ? somaMes(mesAtual, meses) : null,
      jurosCent: meses != null ? somar(previsoes.map((p) => p.jurosCent)) : null,
      semPlano: semFim.filter((p) => p.motivo === "sem_plano").map((p) => p.credor),
      soJuros: semFim.filter((p) => p.motivo === "so_juros").map((p) => p.credor),
    },
  };
}
