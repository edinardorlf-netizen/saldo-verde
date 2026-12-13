import test from "node:test";
import assert from "node:assert/strict";
import { normalizarDivida } from "../../src/dividas/motor/dividas.mjs";
import { CENARIOS, validarCenario, aplicarCenario, simularCenario } from "../../src/dividas/motor/simulador.mjs";

const HOJE = "2026-12-13";
const nd = (id, extra = {}) => normalizarDivida({ credor: `Credor ${id.toUpperCase()}`, tipo: "banco", saldoCent: 100000, taxaMes: 0, forma: "sem_parcela", parcelaCent: 0, diaVenc: null, situacao: "em_dia", titular: "eu", ...extra }, { id, hoje: HOJE });
const DIV = () => [nd("a", { saldoCent: 600000, taxaMes: 300, forma: "parcela_fixa", parcelaCent: 40000 }), nd("b", { saldoCent: 300000, taxaMes: 1000 })];
const CFG = { orcamentoCent: 100000, estrategia: "avalanche" };

test("cinco cenários do brief", () => {
  assert.deepEqual(CENARIOS.map((c) => c.id), ["congelar", "acordo_vista", "acordo_parcelado", "alongar", "renda_extra"]);
});

test("validação dos cenários", () => {
  const ds = DIV();
  assert.deepEqual(validarCenario(ds, { tipo: "congelar", dividaId: "b" }), {});
  assert.deepEqual(validarCenario(ds, { tipo: "congelar", dividaId: "*" }), {});
  assert.ok(validarCenario(ds, { tipo: "congelar", dividaId: "x" }).dividaId);
  assert.ok(validarCenario(ds, { tipo: "x" }).tipo);
  assert.ok(validarCenario(ds, { tipo: "acordo_vista", dividaId: "b", valorCent: 0 }).valorCent);
  assert.ok(validarCenario(ds, { tipo: "acordo_vista", dividaId: "b", valorCent: 300001 }).valorCent);
  assert.deepEqual(validarCenario(ds, { tipo: "acordo_vista", dividaId: "b", valorCent: 200000 }), {});
  assert.ok(validarCenario(ds, { tipo: "acordo_parcelado", dividaId: "b", valorCent: 200000, parcelas: 0 }).parcelas);
  assert.ok(validarCenario(ds, { tipo: "alongar", dividaId: "a", parcelaCent: 0 }).parcelaCent);
  assert.ok(validarCenario(ds, { tipo: "alongar", dividaId: "a", parcelaCent: 100, taxaMes: -1 }).taxaMes);
  assert.ok(validarCenario(ds, { tipo: "renda_extra" }).mensalCent);
  assert.deepEqual(validarCenario(ds, { tipo: "renda_extra", unicaCent: 1 }), {});
});

test("juros congelados: menos juros e termina antes", () => {
  const r = simularCenario(DIV(), { tipo: "congelar", dividaId: "b" }, CFG, "2026-12");
  assert.ok(r.economia.jurosCent > 0);
  assert.ok(r.economia.meses >= 0);
  assert.equal(r.dividas.find((d) => d.id === "b").taxaMes, 0);
  const todas = simularCenario(DIV(), { tipo: "congelar", dividaId: "*" }, CFG, "2026-12");
  assert.equal(todas.novo.jurosCent, 0);
  assert.equal(todas.novo.totalMeses, 9, "9.000,00 sem juros a 1.000,00 por mês");
});

test("acordo à vista: a dívida sai, o valor pago à parte entra no total", () => {
  const r = simularCenario(DIV(), { tipo: "acordo_vista", dividaId: "b", valorCent: 200000 }, CFG, "2026-12");
  assert.equal(r.descontoCent, 100000);
  assert.equal(r.aParteCent, 200000);
  assert.equal(r.dividas.some((d) => d.id === "b"), false);
  assert.equal(r.totalNovoCent, r.novo.pagoCent + 200000);
  assert.equal(r.economia.totalCent, r.totalBaseCent - r.totalNovoCent);
  assert.ok(r.economia.totalCent > 100000, "economiza o desconto e os juros que deixaria de pagar");
});

test("acordo parcelado: vira parcela fixa sem juros e o valor por mês sobe se precisar", () => {
  const ds = DIV();
  const ap = aplicarCenario(ds, { tipo: "acordo_parcelado", dividaId: "b", valorCent: 240000, parcelas: 3 }, { orcamentoCent: 50000 });
  const b = ap.dividas.find((d) => d.id === "b");
  assert.deepEqual([b.saldoCent, b.taxaMes, b.forma, b.parcelaCent, b.situacao], [240000, 0, "parcela_fixa", 80000, "em_acordo"]);
  assert.equal(ap.minimoDepoisCent, 120000);
  assert.equal(ap.orcamentoCent, 120000);
  assert.equal(ap.orcamentoSubiu, true);
  assert.equal(aplicarCenario(ds, { tipo: "acordo_parcelado", dividaId: "b", valorCent: 100000, parcelas: 3 }, {}).dividas.find((d) => d.id === "b").parcelaCent, 33334, "arredonda a parcela para cima");
});

test("parcela menor: o combinado cai", () => {
  const ap = aplicarCenario(DIV(), { tipo: "alongar", dividaId: "a", parcelaCent: 25000 }, { orcamentoCent: 100000 });
  assert.equal(ap.minimoAntesCent, 40000 + 0);
  assert.equal(ap.minimoDepoisCent, 25000);
  assert.equal(ap.dividas.find((d) => d.id === "a").taxaMes, 300, "mantém os juros se não informar");
  assert.equal(aplicarCenario(DIV(), { tipo: "alongar", dividaId: "a", parcelaCent: 25000, taxaMes: 150 }, {}).dividas.find((d) => d.id === "a").taxaMes, 150);
});

test("dinheiro extra: por mês acelera; valor único abate na ordem do plano", () => {
  const mes = simularCenario(DIV(), { tipo: "renda_extra", mensalCent: 50000 }, CFG, "2026-12");
  assert.equal(mes.orcamentoCent, 150000);
  assert.ok(mes.economia.meses > 0 && mes.economia.jurosCent > 0);
  const unica = aplicarCenario(DIV(), { tipo: "renda_extra", unicaCent: 350000 }, { orcamentoCent: 100000, estrategia: "avalanche" });
  assert.deepEqual(unica.dividas.map((d) => [d.id, d.saldoCent]), [["a", 550000]], "B (juros maiores) some e o resto abate A");
  assert.equal(unica.aParteCent, 350000);
  const sobra = aplicarCenario(DIV(), { tipo: "renda_extra", unicaCent: 2000000 }, { orcamentoCent: 100000 });
  assert.deepEqual([sobra.dividas.length, sobra.aParteCent], [0, 900000], "só conta o que foi usado");
});

test("quando o plano de hoje não termina, mostra o novo sem diferenças", () => {
  const ds = [nd("p", { tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros" })];
  const r = simularCenario(ds, { tipo: "congelar", dividaId: "p" }, { orcamentoCent: 25000 }, "2026-12");
  assert.equal(r.base.motivo, "nao_termina");
  assert.equal(r.economia, null);
  assert.equal(r.totalBaseCent, null);
  assert.deepEqual([r.novo.viavel, r.novo.totalMeses], [true, 20], "sem juros, os 250,00 por mês passam a abater: 5.000,00 em 20 meses");
});

test("valor do plano abaixo do combinado usa o combinado", () => {
  const r = simularCenario(DIV(), { tipo: "renda_extra", mensalCent: 10000 }, { orcamentoCent: 0 }, "2026-12");
  assert.equal(r.orcamentoBaseCent, 40000);
  assert.equal(r.orcamentoCent, 50000);
});
