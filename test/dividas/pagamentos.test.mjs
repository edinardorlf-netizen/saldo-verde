import test from "node:test";
import assert from "node:assert/strict";
import { normalizarDivida } from "../../src/dividas/motor/dividas.mjs";
import {
  sugerirDivisao, validarPagamento, montarPagamento, aplicarPagamento, desfazerPagamento,
  historico, totaisPagos, progresso, parcelasPrevistas, registrar, desfazer, pularMes, excluirDividas, CATEGORIA,
} from "../../src/dividas/motor/pagamentos.mjs";

const HOJE = "2026-12-13";
const nd = (extra = {}, id = "a") => normalizarDivida({ credor: "Credor A", tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros", parcelaCent: 0, diaVenc: 10, situacao: "em_dia", titular: "eu", ...extra }, { id, hoje: HOJE });
const dados = (...debts) => ({ debts, debtPays: [], tx: [], goal: 1000 });

test("sugestão: primeiro os juros do mês, o resto abate a dívida", () => {
  const d = nd(); // juros do mês: 5% de 5.000,00 = 250,00
  assert.deepEqual(sugerirDivisao(d, 25000), { jurosCent: 25000, principalCent: 0 });
  assert.deepEqual(sugerirDivisao(d, 10000), { jurosCent: 10000, principalCent: 0 });
  assert.deepEqual(sugerirDivisao(d, 100000), { jurosCent: 25000, principalCent: 75000 });
  assert.deepEqual(sugerirDivisao(nd({ taxaMes: 0, forma: "sem_parcela" }), 30000), { jurosCent: 0, principalCent: 30000 });
});

test("validação do pagamento", () => {
  const d = nd();
  assert.deepEqual(validarPagamento(d, { valorCent: 25000, jurosCent: 25000, data: HOJE }, HOJE), {});
  assert.ok(validarPagamento(d, { valorCent: 0, jurosCent: 0, data: HOJE }, HOJE).valorCent);
  assert.ok(validarPagamento(d, { valorCent: NaN, jurosCent: 0, data: HOJE }, HOJE).valorCent);
  assert.ok(validarPagamento(d, { valorCent: 100, jurosCent: 200, data: HOJE }, HOJE).jurosCent);
  assert.ok(validarPagamento(d, { valorCent: 100, jurosCent: -1, data: HOJE }, HOJE).jurosCent);
  assert.ok(validarPagamento(d, { valorCent: 600000, jurosCent: 0, data: HOJE }, HOJE).valorCent, "abate mais que o saldo");
  assert.deepEqual(validarPagamento(d, { valorCent: 525000, jurosCent: 25000, data: HOJE }, HOJE), {}, "quitar com juros é válido");
  assert.ok(validarPagamento(d, { valorCent: 100, jurosCent: 0, data: "2026-12-14" }, HOJE).data);
  assert.ok(validarPagamento(d, { valorCent: 100, jurosCent: 0, data: "2026-02-30" }, HOJE).data);
});

test("só o principal abate o saldo", () => {
  const d = nd();
  const pg = montarPagamento(d, { valorCent: 100000, jurosCent: 25000, data: HOJE }, { id: "p1", txId: "t1" });
  assert.equal(pg.principalCent, 75000);
  assert.equal(pg.mesRef, "2026-12");
  const depois = aplicarPagamento(d, pg);
  assert.equal(depois.saldoCent, 425000);
  assert.equal(depois.situacao, "em_dia");
  assert.deepEqual(desfazerPagamento(depois, pg), d);
});

test("pagamento só de juros não muda o saldo", () => {
  const d = nd();
  const pg = montarPagamento(d, { valorCent: 25000, jurosCent: 25000, data: HOJE }, { id: "p1" });
  assert.equal(aplicarPagamento(d, pg).saldoCent, 500000);
});

test("quitar marca como quitada e desfazer devolve a situação anterior", () => {
  const d = nd({ situacao: "atrasada" });
  const pg = montarPagamento(d, { valorCent: 525000, jurosCent: 25000, data: HOJE }, { id: "p1" });
  assert.equal(pg.situacaoAntes, "atrasada");
  const quitada = aplicarPagamento(d, pg);
  assert.equal(quitada.saldoCent, 0);
  assert.equal(quitada.situacao, "quitada");
  const volta = desfazerPagamento(quitada, pg);
  assert.equal(volta.saldoCent, 500000);
  assert.equal(volta.situacao, "atrasada");
});

test("histórico por credor e totais separados", () => {
  const pays = [
    { id: "1", dividaId: "a", data: "2026-10-10", valorCent: 25000, jurosCent: 25000, principalCent: 0 },
    { id: "2", dividaId: "b", data: "2026-11-05", valorCent: 68000, jurosCent: 40000, principalCent: 28000 },
    { id: "3", dividaId: "a", data: "2026-11-10", valorCent: 50000, jurosCent: 25000, principalCent: 25000 },
  ];
  assert.deepEqual(historico(pays, "a").map((p) => p.id), ["3", "1"]);
  assert.deepEqual(totaisPagos(pays, "a"), { quantidade: 2, totalCent: 75000, jurosCent: 50000, principalCent: 25000 });
  assert.deepEqual(totaisPagos(pays), { quantidade: 3, totalCent: 143000, jurosCent: 90000, principalCent: 53000 });
  assert.deepEqual(totaisPagos([], "a"), { quantidade: 0, totalCent: 0, jurosCent: 0, principalCent: 0 });
});

test("progresso do que já foi abatido", () => {
  assert.equal(progresso(nd()), 0);
  assert.equal(progresso({ ...nd(), saldoCent: 375000 }), 25);
  assert.equal(progresso({ ...nd(), saldoCent: 0, situacao: "quitada" }), 100);
  assert.equal(progresso({ saldoCent: 0, saldoInicialCent: 0, situacao: "quitada" }), 100);
});

test("parcelas previstas: valor mensal, dia ajustado ao mês, a partir do cadastro", () => {
  const a = nd(); // só juros, 250,00, dia 10, cadastrada em 2026-12
  const b = nd({ forma: "parcela_fixa", parcelaCent: 68000, diaVenc: 31 }, "b");
  const c = nd({ forma: "sem_parcela" }, "c");
  const lista = parcelasPrevistas([a, b, c], [], "2026-01", "2027-02");
  assert.deepEqual(lista.filter((x) => x.dividaId === "a").map((x) => x.data), ["2026-12-10", "2027-01-10", "2027-02-10"]);
  assert.deepEqual(lista.filter((x) => x.dividaId === "b").map((x) => x.data), ["2026-12-31", "2027-01-31", "2027-02-28"]);
  assert.equal(lista.find((x) => x.dividaId === "a").valorCent, 25000);
  assert.equal(lista.find((x) => x.dividaId === "b").valorCent, 68000);
  assert.equal(lista.some((x) => x.dividaId === "c"), false);
});

test("parcela some quando o mês foi pago, pulado ou a dívida foi quitada", () => {
  const a = nd();
  const pago = [{ id: "1", dividaId: "a", mesRef: "2026-12", data: "2026-12-10", valorCent: 25000, jurosCent: 25000, principalCent: 0 }];
  assert.deepEqual(parcelasPrevistas([a], pago, "2026-12", "2027-01").map((x) => x.mes), ["2027-01"]);
  assert.deepEqual(parcelasPrevistas([{ ...a, pulados: ["2027-01"] }], [], "2026-12", "2027-01").map((x) => x.mes), ["2026-12"]);
  assert.deepEqual(parcelasPrevistas([{ ...a, saldoCent: 0, situacao: "quitada" }], [], "2026-12", "2027-01"), []);
  assert.deepEqual(parcelasPrevistas([{ ...a, diaVenc: null }], [], "2026-12", "2027-01"), []);
});

test("registrar: abate o saldo, guarda o pagamento e cria o gasto do mês", () => {
  const d0 = dados(nd(), nd({}, "b"));
  const d1 = registrar(d0, "a", { valorCent: 100000, jurosCent: 25000, data: "2026-12-10" }, { id: "p1", txId: "t1", hoje: HOJE });
  assert.equal(d1.debts[0].saldoCent, 425000);
  assert.equal(d1.debts[1].saldoCent, 500000);
  assert.equal(d1.debtPays.length, 1);
  assert.deepEqual(d1.tx, [{ id: "t1", type: "gasto", desc: "Dívida: Credor A", amount: 1000, cat: CATEGORIA, date: "2026-12-10", status: "pago", paidDate: HOJE, debtPayId: "p1" }]);
  assert.equal(d1.goal, 1000);
  assert.equal(d0.debts[0].saldoCent, 500000, "não altera a entrada");
  assert.equal(registrar(d0, "nao-existe", { valorCent: 1, jurosCent: 0, data: HOJE }, { id: "x", txId: "y" }), d0);
});

test("desfazer: volta tudo ao que era", () => {
  const d0 = dados(nd());
  const d1 = registrar(d0, "a", { valorCent: 100000, jurosCent: 25000, data: "2026-12-10" }, { id: "p1", txId: "t1", hoje: HOJE });
  assert.deepEqual(desfazer(d1, "p1"), d0);
  const orfao = { ...d0, tx: [{ id: "t9", debtPayId: "sumiu" }, { id: "t0" }] };
  assert.deepEqual(desfazer(orfao, "sumiu").tx, [{ id: "t0" }]);
});

test("centavos: várias parcelas quebradas somam exatamente", () => {
  let d = dados(nd({ saldoCent: 100000, taxaMes: 0, forma: "sem_parcela" }));
  for (let i = 0; i < 3; i++) d = registrar(d, "a", { valorCent: 33333, jurosCent: 0, data: HOJE }, { id: `p${i}`, txId: `t${i}`, hoje: HOJE });
  assert.equal(d.debts[0].saldoCent, 1);
  assert.equal(totaisPagos(d.debtPays, "a").principalCent, 99999);
});

test("pular mês e excluir dívida", () => {
  const d0 = dados(nd(), nd({}, "b"));
  const d1 = pularMes(pularMes(d0, "a", "2027-01"), "a", "2027-01");
  assert.deepEqual(d1.debts[0].pulados, ["2027-01"]);
  const d2 = registrar(d1, "a", { valorCent: 25000, jurosCent: 25000, data: HOJE }, { id: "p1", txId: "t1", hoje: HOJE });
  const d3 = excluirDividas(d2, ["a"]);
  assert.deepEqual(d3.debts.map((d) => d.id), ["b"]);
  assert.deepEqual(d3.debtPays, []);
  assert.equal(d3.tx.length, 1, "o gasto continua no histórico do mês");
});

test("editar a dívida preserva os meses pulados", () => {
  const a = { ...nd(), pulados: ["2027-01"] };
  assert.deepEqual(normalizarDivida({ ...a, credor: "Credor A2" }, { hoje: HOJE, anterior: a }).pulados, ["2027-01"]);
});
