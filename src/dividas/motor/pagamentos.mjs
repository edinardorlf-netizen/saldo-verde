/* =====================================================================
   Sair das Dívidas · pagamentos (regras, sem tela)

   Um pagamento:
     id, dividaId, data (AAAA-MM-DD), mesRef (AAAA-MM: a que mês ele se refere),
     valorCent, jurosCent, principalCent, txId (lançamento de gasto ligado a ele),
     situacaoAntes (só quando o pagamento quitou a dívida)
   valorCent = jurosCent + principalCent. Só o principal abate o saldo.
   Funções puras: quem chama informa a data de hoje e os ids.
   ===================================================================== */
import { somar } from "./dinheiro.mjs";
import { ativa, jurosDoMes, custoMensal } from "./dividas.mjs";

export const CATEGORIA = "dividas";

const inteiro = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);
const dataValida = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const [y, m, d] = s.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};
const pad = (n) => String(n).padStart(2, "0");
const diasNoMes = (mes) => { const [y, m] = mes.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const somaMes = (mes, n) => { const [y, m] = mes.split("-").map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };

/** Como dividir um valor pago: primeiro os juros do mês, o resto abate a dívida. */
export function sugerirDivisao(divida, valorCent) {
  const valor = Math.max(0, inteiro(valorCent) || 0);
  const jurosCent = Math.min(valor, jurosDoMes(divida));
  return { jurosCent, principalCent: valor - jurosCent };
}

/** Confere um pagamento. Devolve { campo: "mensagem" }; vazio = tudo certo. */
export function validarPagamento(divida, p, hoje) {
  const e = {};
  const valor = inteiro(p.valorCent);
  if (Number.isNaN(valor) || valor <= 0) e.valorCent = "Informe o valor pago.";
  const juros = inteiro(p.jurosCent);
  if (Number.isNaN(juros) || juros < 0) e.jurosCent = "Informe quanto do pagamento foi de juros (pode ser zero).";
  else if (!e.valorCent && juros > valor) e.jurosCent = "Os juros não podem ser maiores que o valor pago.";
  else if (!e.valorCent && valor - juros > divida.saldoCent) e.valorCent = "Esse valor abate mais do que você deve. Confira o valor ou a parte de juros.";
  if (!dataValida(p.data)) e.data = "Informe a data do pagamento.";
  else if (hoje && p.data > hoje) e.data = "A data do pagamento não pode ser no futuro.";
  return e;
}

/** Monta o pagamento no formato guardado. */
export function montarPagamento(divida, p, { id, txId } = {}) {
  const valorCent = inteiro(p.valorCent), jurosCent = inteiro(p.jurosCent);
  const principalCent = valorCent - jurosCent;
  const pg = { id, dividaId: divida.id, data: p.data, mesRef: /^\d{4}-\d{2}$/.test(p.mesRef || "") ? p.mesRef : p.data.slice(0, 7), valorCent, jurosCent, principalCent, txId: txId || null };
  if (principalCent >= divida.saldoCent && divida.situacao !== "quitada") pg.situacaoAntes = divida.situacao;
  return pg;
}

/** A dívida depois do pagamento: o principal abate o saldo; saldo zerado = quitada. */
export function aplicarPagamento(divida, pg) {
  const saldoCent = Math.max(0, divida.saldoCent - pg.principalCent);
  return { ...divida, saldoCent, situacao: saldoCent === 0 ? "quitada" : divida.situacao };
}

/** A dívida como estava antes do pagamento. */
export function desfazerPagamento(divida, pg) {
  const saldoCent = divida.saldoCent + pg.principalCent;
  const situacao = divida.situacao === "quitada" && saldoCent > 0 ? (pg.situacaoAntes || "em_dia") : divida.situacao;
  return { ...divida, saldoCent, saldoInicialCent: Math.max(divida.saldoInicialCent || 0, saldoCent), situacao };
}

/** Pagamentos de uma dívida, do mais recente para o mais antigo. */
export function historico(pagamentos, dividaId) {
  return (pagamentos || []).filter((p) => p.dividaId === dividaId)
    .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
}

/** Quanto já foi pago (de uma dívida, ou de todas): total, juros e principal. */
export function totaisPagos(pagamentos, dividaId) {
  const lista = (pagamentos || []).filter((p) => dividaId == null || p.dividaId === dividaId);
  return {
    quantidade: lista.length,
    totalCent: somar(lista.map((p) => p.valorCent)),
    jurosCent: somar(lista.map((p) => p.jurosCent)),
    principalCent: somar(lista.map((p) => p.principalCent)),
  };
}

/** Quanto do valor original já foi abatido, de 0 a 100. */
export function progresso(divida) {
  const inicial = Math.max(divida.saldoInicialCent || 0, divida.saldoCent || 0);
  if (inicial <= 0) return divida.situacao === "quitada" ? 100 : 0;
  return Math.min(100, Math.max(0, Math.floor(((inicial - divida.saldoCent) * 100) / inicial)));
}

/** Parcelas das dívidas que ainda não foram pagas, entre dois meses (inclusive).
    Entram dívidas em aberto com valor mensal e dia de vencimento, a partir do mês do cadastro.
    Um mês some da lista quando há pagamento referente a ele ou quando foi pulado. */
export function parcelasPrevistas(dividas, pagamentos, deMes, ateMes) {
  const saida = [];
  for (const d of dividas || []) {
    if (!ativa(d) || !d.diaVenc || d.forma === "sem_parcela") continue;
    const valorCent = custoMensal(d);
    if (valorCent <= 0) continue;
    const inicio = /^\d{4}-\d{2}/.test(d.criadoEm || "") ? d.criadoEm.slice(0, 7) : deMes;
    let mes = inicio > deMes ? inicio : deMes;
    for (let guarda = 0; mes <= ateMes && guarda < 240; guarda++, mes = somaMes(mes, 1)) {
      if ((d.pulados || []).includes(mes)) continue;
      if ((pagamentos || []).some((p) => p.dividaId === d.id && p.mesRef === mes)) continue;
      saida.push({ dividaId: d.id, mes, credor: d.credor, valorCent, data: `${mes}-${pad(Math.min(d.diaVenc, diasNoMes(mes)))}` });
    }
  }
  return saida;
}

/* ---------- operações sobre os dados do app ----------
   dados = { debts, debtPays, tx, ... }. Cada pagamento gera um lançamento de gasto
   já pago, para aparecer no mês junto das outras despesas. */

/** Registra um pagamento já validado. Devolve os dados novos. */
export function registrar(dados, dividaId, p, { id, txId, hoje } = {}) {
  const divida = (dados.debts || []).find((d) => d.id === dividaId);
  if (!divida) return dados;
  const pg = montarPagamento(divida, p, { id, txId });
  const tx = { id: txId, type: "gasto", desc: `Dívida: ${divida.credor}`, amount: pg.valorCent / 100, cat: CATEGORIA, date: pg.data, status: "pago", paidDate: hoje || pg.data, debtPayId: id };
  return {
    ...dados,
    debts: dados.debts.map((d) => (d.id === dividaId ? aplicarPagamento(d, pg) : d)),
    debtPays: [...(dados.debtPays || []), pg],
    tx: [...(dados.tx || []), tx],
  };
}

/** Desfaz um pagamento: devolve o saldo e apaga o lançamento ligado a ele. */
export function desfazer(dados, pagamentoId) {
  const pg = (dados.debtPays || []).find((p) => p.id === pagamentoId);
  if (!pg) return { ...dados, tx: (dados.tx || []).filter((t) => t.debtPayId !== pagamentoId) };
  return {
    ...dados,
    debts: (dados.debts || []).map((d) => (d.id === pg.dividaId ? desfazerPagamento(d, pg) : d)),
    debtPays: dados.debtPays.filter((p) => p.id !== pagamentoId),
    tx: (dados.tx || []).filter((t) => t.id !== pg.txId && t.debtPayId !== pagamentoId),
  };
}

/** Não cobrar a parcela de um mês (ela some das contas a pagar daquele mês). */
export function pularMes(dados, dividaId, mes) {
  return { ...dados, debts: (dados.debts || []).map((d) => (d.id === dividaId && !(d.pulados || []).includes(mes) ? { ...d, pulados: [...(d.pulados || []), mes] } : d)) };
}

/** Apaga dívidas e, junto, os pagamentos e as negociações delas (os lançamentos de gasto ficam no histórico do mês). */
export function excluirDividas(dados, ids) {
  const fora = new Set(ids);
  return { ...dados, debts: (dados.debts || []).filter((d) => !fora.has(d.id)), debtPays: (dados.debtPays || []).filter((p) => !fora.has(p.dividaId)), debtNegs: (dados.debtNegs || []).filter((r) => !fora.has(r.dividaId)) };
}
