import test from "node:test";
import assert from "node:assert/strict";
import { normalizarDivida } from "../../src/dividas/motor/dividas.mjs";
import { registrar } from "../../src/dividas/motor/pagamentos.mjs";
import { previsaoDaDivida, pesoNaRenda, painel } from "../../src/dividas/motor/painel.mjs";

const HOJE = "2026-12-13";
const nd = (extra = {}, id = "a") => normalizarDivida({ credor: "Credor A", tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros", parcelaCent: 0, diaVenc: 10, situacao: "em_dia", titular: "eu", ...extra }, { id, hoje: HOJE });

test("previsão: parcela sem juros divide o saldo", () => {
  assert.deepEqual(previsaoDaDivida(nd({ saldoCent: 100000, taxaMes: 0, forma: "parcela_fixa", parcelaCent: 25000 })), { meses: 4, jurosCent: 0 });
  assert.deepEqual(previsaoDaDivida(nd({ saldoCent: 100001, taxaMes: 0, forma: "parcela_fixa", parcelaCent: 25000 })), { meses: 5, jurosCent: 0 });
});

test("previsão: com juros, cada mês paga juros sobre o saldo e abate o resto", () => {
  // 1.000,00 a 10% com parcela de 600,00: mês 1 juros 100 abate 500; mês 2 juros 50 abate 500
  assert.deepEqual(previsaoDaDivida(nd({ saldoCent: 100000, taxaMes: 1000, forma: "parcela_fixa", parcelaCent: 60000 })), { meses: 2, jurosCent: 15000 });
});

test("previsão: quem paga só os juros nunca termina", () => {
  assert.deepEqual(previsaoDaDivida(nd()), { motivo: "so_juros" });
  assert.deepEqual(previsaoDaDivida(nd({ parcelaCent: 25000 })), { motivo: "so_juros" }, "valor igual aos juros");
  assert.deepEqual(previsaoDaDivida(nd({ forma: "parcela_fixa", parcelaCent: 20000 })), { motivo: "so_juros" }, "parcela menor que os juros");
  assert.equal(previsaoDaDivida(nd({ parcelaCent: 50000 })).meses > 0, true, "pagando mais que os juros, termina");
});

test("previsão: sem valor combinado não há previsão; quitada é zero", () => {
  assert.deepEqual(previsaoDaDivida(nd({ forma: "sem_parcela" })), { motivo: "sem_plano" });
  assert.deepEqual(previsaoDaDivida(nd({ situacao: "quitada" })), { meses: 0, jurosCent: 0 });
});

test("peso na renda: faixas de 30% e 50%", () => {
  assert.deepEqual(pesoNaRenda(30000, 100000), { pct: 30, nivel: "ok" });
  assert.deepEqual(pesoNaRenda(31000, 100000), { pct: 31, nivel: "atencao" });
  assert.deepEqual(pesoNaRenda(50000, 100000), { pct: 50, nivel: "atencao" });
  assert.deepEqual(pesoNaRenda(51000, 100000), { pct: 51, nivel: "alerta" });
  assert.deepEqual(pesoNaRenda(51000, 0), { pct: null, nivel: "sem_renda" });
  assert.deepEqual(pesoNaRenda(0, 100000), { pct: 0, nivel: "ok" });
});

test("painel: totais, pagos, progresso e renda", () => {
  let dados = { debts: [nd({ saldoCent: 100000, taxaMes: 1000, forma: "parcela_fixa", parcelaCent: 60000 }), nd({ saldoCent: 300000, taxaMes: 0, forma: "parcela_fixa", parcelaCent: 50000 }, "b")], debtPays: [], tx: [] };
  dados = registrar(dados, "a", { valorCent: 60000, jurosCent: 10000, data: HOJE }, { id: "p1", txId: "t1", hoje: HOJE });
  const p = painel(dados.debts, dados.debtPays, { rendaCent: 300000, hoje: HOJE });
  assert.equal(p.totalCent, 350000);
  assert.equal(p.custoMensalCent, 55000 + 50000, "a última parcela de A é só o que falta com os juros");
  assert.equal(p.jurosMesCent, 5000);
  assert.deepEqual(p.pagos, { quantidade: 1, totalCent: 60000, jurosCent: 10000, principalCent: 50000 });
  assert.equal(p.inicialCent, 400000);
  assert.equal(p.abatidoCent, 50000);
  assert.equal(p.progressoPct, 12);
  assert.deepEqual(p.renda, { rendaCent: 300000, pct: 35, nivel: "atencao", jurosPct: 2 });
  assert.deepEqual(p.previsao, { meses: 6, mes: "2027-06", jurosCent: 5000, semPlano: [], soJuros: [] });
});

test("painel: sem previsão quando alguma dívida não diminui", () => {
  const p = painel([nd(), nd({ forma: "sem_parcela" }, "b"), nd({ taxaMes: 0, forma: "parcela_fixa", parcelaCent: 50000 }, "c")], [], { hoje: HOJE });
  assert.equal(p.previsao.meses, null);
  assert.equal(p.previsao.mes, null);
  assert.deepEqual(p.previsao.soJuros, ["Credor A"]);
  assert.deepEqual(p.previsao.semPlano, ["Credor A"]);
  assert.equal(p.renda.nivel, "sem_renda");
  assert.equal(p.crescendo, false);
  assert.equal(painel([nd(), nd({ forma: "sem_parcela" }, "b")], [], { hoje: HOJE }).crescendo, true, "250,00 pagos por mês contra 500,00 de juros");
});

test("painel: lista vazia, tudo quitado e pagamentos órfãos", () => {
  const vazio = painel([], [], { hoje: HOJE });
  assert.equal(vazio.totalCent, 0);
  assert.equal(vazio.progressoPct, 0);
  assert.equal(vazio.previsao.meses, null);
  const quitado = painel([{ ...nd(), saldoCent: 0, situacao: "quitada" }], [{ id: "x", dividaId: "outra", valorCent: 5, jurosCent: 5, principalCent: 0 }], { hoje: HOJE });
  assert.equal(quitado.progressoPct, 100);
  assert.equal(quitado.pagos.quantidade, 0, "pagamento de dívida que não existe não entra");
});

test("painel: virada de ano na data estimada", () => {
  const p = painel([nd({ saldoCent: 130000, taxaMes: 0, forma: "parcela_fixa", parcelaCent: 10000 })], [], { hoje: "2026-12-13" });
  assert.equal(p.previsao.meses, 13);
  assert.equal(p.previsao.mes, "2028-01");
});
