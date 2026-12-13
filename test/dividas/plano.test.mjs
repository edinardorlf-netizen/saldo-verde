import test from "node:test";
import assert from "node:assert/strict";
import { normalizarDivida } from "../../src/dividas/motor/dividas.mjs";
import { ordemDePrioridade, minimoMensal, simularPlano, compararPlanos, ESTRATEGIAS } from "../../src/dividas/motor/plano.mjs";

const HOJE = "2026-12-13";
const nd = (id, extra = {}) => normalizarDivida({ credor: `Credor ${id.toUpperCase()}`, tipo: "banco", saldoCent: 100000, taxaMes: 0, forma: "sem_parcela", parcelaCent: 0, diaVenc: null, situacao: "em_dia", titular: "eu", ...extra }, { id, hoje: HOJE });
const soma = (l, k) => l.reduce((s, x) => s + x[k], 0);

test("fila: avalanche, bola de neve, manual e terceiros primeiro", () => {
  const ds = [nd("a", { saldoCent: 500000, taxaMes: 200 }), nd("b", { saldoCent: 100000, taxaMes: 500 }), nd("c", { saldoCent: 300000, taxaMes: 1200, titular: "outro", titularNome: "Pessoa" }), nd("q", { situacao: "quitada" })];
  assert.deepEqual(ordemDePrioridade(ds, { estrategia: "avalanche" }), ["c", "b", "a"]);
  assert.deepEqual(ordemDePrioridade(ds, { estrategia: "bola_de_neve" }), ["b", "c", "a"]);
  assert.deepEqual(ordemDePrioridade(ds, { estrategia: "manual", ordem: ["a", "c"] }), ["a", "c", "b"]);
  assert.deepEqual(ordemDePrioridade(ds, { estrategia: "bola_de_neve", terceirosPrimeiro: true }), ["c", "b", "a"]);
  assert.deepEqual(ordemDePrioridade(ds, { estrategia: "manual", ordem: ["a", "b", "c"], terceirosPrimeiro: true }), ["c", "a", "b"]);
  assert.equal(ESTRATEGIAS.length, 3);
});

test("mínimo mensal soma parcelas e juros do 'só juros'", () => {
  const ds = [nd("a", { forma: "parcela_fixa", parcelaCent: 30000 }), nd("b", { tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros" }), nd("c")];
  assert.equal(minimoMensal(ds), 30000 + 25000);
  assert.equal(minimoMensal([nd("a", { saldoCent: 10000, forma: "parcela_fixa", parcelaCent: 30000 })]), 10000, "nunca mais do que deve");
});

test("sem juros: o valor mensal divide o total e o último mês paga só o resto", () => {
  const p = simularPlano([nd("a", { saldoCent: 100000 }), nd("b", { saldoCent: 50000 })], { orcamentoCent: 40000, estrategia: "bola_de_neve", mesInicial: "2026-12" });
  assert.equal(p.viavel, true);
  assert.equal(p.totalMeses, 4);
  assert.equal(p.mesFinal, "2027-03");
  assert.equal(p.jurosCent, 0);
  assert.equal(p.pagoCent, 150000);
  assert.deepEqual(p.meses.map((m) => m.pagoCent), [40000, 40000, 40000, 30000]);
  assert.deepEqual(p.meses.map((m) => m.saldoCent), [110000, 70000, 30000, 0]);
  assert.deepEqual(p.quitacoes.map((q) => [q.id, q.mes]), [["b", "2027-01"], ["a", "2027-03"]]);
  assert.deepEqual(p.meses[1].quitadas, ["Credor B"]);
  assert.deepEqual(p.meses[1].linhas.map((l) => [l.id, l.pagoCent]), [["b", 10000], ["a", 30000]], "o que sobra passa para a próxima no mesmo mês");
});

test("as contas fecham: pago = juros + principal, principal = dívida inicial", () => {
  const ds = [nd("a", { saldoCent: 1280000, taxaMes: 389, forma: "parcela_fixa", parcelaCent: 68000 }), nd("b", { saldoCent: 342050, taxaMes: 1250 }), nd("c", { tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros" })];
  const p = simularPlano(ds, { orcamentoCent: 200000, estrategia: "avalanche", mesInicial: "2026-12" });
  assert.equal(p.viavel, true);
  assert.equal(p.pagoCent, soma(p.meses, "pagoCent"));
  assert.equal(p.jurosCent, soma(p.meses, "jurosCent"));
  assert.equal(p.pagoCent, 1280000 + 342050 + 500000 + p.jurosCent);
  assert.ok(p.meses.every((m) => m.pagoCent <= 200000 && m.pagoCent === m.jurosCent + m.principalCent));
  assert.ok(p.meses.slice(0, -1).every((m) => m.pagoCent === 200000), "usa o valor inteiro até o último mês");
  assert.equal(p.quitacoes[0].id, "b", "a de juros mais altos acaba primeiro");
  assert.equal(p.quitacoes.length, 3);
});

test("avalanche paga menos juros que bola de neve; bola de neve quita a primeira antes", () => {
  const ds = [nd("a", { saldoCent: 1000000, taxaMes: 800 }), nd("b", { saldoCent: 200000, taxaMes: 100 })];
  const av = simularPlano(ds, { orcamentoCent: 150000, estrategia: "avalanche", mesInicial: "2026-12" });
  const bn = simularPlano(ds, { orcamentoCent: 150000, estrategia: "bola_de_neve", mesInicial: "2026-12" });
  assert.ok(av.jurosCent < bn.jurosCent);
  assert.ok(bn.quitacoes[0].numero < av.quitacoes[0].numero);
  const c = compararPlanos(bn, av);
  assert.ok(c.jurosCent > 0 && c.meses >= 0);
  assert.equal(compararPlanos(av, { viavel: false }), null);
});

test("juros não pagos: com pessoa ficam à parte (simples); no banco entram no saldo", () => {
  const pessoa = simularPlano([nd("p", { tipo: "pessoa", saldoCent: 100000, taxaMes: 1000 }), nd("z", { saldoCent: 300000 })], { orcamentoCent: 100000, estrategia: "manual", ordem: ["z", "p"], mesInicial: "2026-12" });
  // 3 meses pagando só Z: P acumula 3 x 100,00 de juros simples = 1.300,00 devidos
  assert.equal(pessoa.meses[2].linhas.find((l) => l.id === "p").saldoCent, 130000);
  const banco = simularPlano([nd("p", { tipo: "banco", saldoCent: 100000, taxaMes: 1000 }), nd("z", { saldoCent: 300000 })], { orcamentoCent: 100000, estrategia: "manual", ordem: ["z", "p"], mesInicial: "2026-12" });
  // juros sobre juros: 1.000 x 1,1^3 = 1.331,00
  assert.equal(banco.meses[2].linhas.find((l) => l.id === "p").saldoCent, 133100);
});

test("mínimos são pagos antes de sobrar para a fila", () => {
  const ds = [nd("a", { saldoCent: 600000, forma: "parcela_fixa", parcelaCent: 50000 }), nd("b", { saldoCent: 100000, taxaMes: 1000 })];
  const p = simularPlano(ds, { orcamentoCent: 80000, estrategia: "avalanche", mesInicial: "2026-12" });
  assert.deepEqual(p.meses[0].linhas.map((l) => [l.id, l.pagoCent]), [["b", 30000], ["a", 50000]]);
});

test("situações sem plano", () => {
  assert.equal(simularPlano([], { orcamentoCent: 100 }).motivo, "sem_dividas");
  assert.equal(simularPlano([nd("a")], { orcamentoCent: 0 }).motivo, "sem_valor");
  const baixo = simularPlano([nd("a", { forma: "parcela_fixa", parcelaCent: 30000 })], { orcamentoCent: 20000 });
  assert.deepEqual([baixo.viavel, baixo.motivo, baixo.minimoCent], [false, "abaixo_do_minimo", 30000]);
  assert.equal(simularPlano([nd("a", { saldoCent: 1000000, taxaMes: 1000 })], { orcamentoCent: 50000 }).motivo, "nao_termina", "paga menos que os juros");
  assert.equal(simularPlano([nd("a", { tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros" })], { orcamentoCent: 25000 }).motivo, "nao_termina", "só os juros nunca quita");
});

test("terceiros primeiro muda quem é quitado antes", () => {
  const ds = [nd("a", { saldoCent: 100000, taxaMes: 900 }), nd("t", { saldoCent: 100000, taxaMes: 100, titular: "outro", titularNome: "Pessoa" })];
  assert.equal(simularPlano(ds, { orcamentoCent: 60000, mesInicial: "2026-12" }).quitacoes[0].id, "a");
  assert.equal(simularPlano(ds, { orcamentoCent: 60000, terceirosPrimeiro: true, mesInicial: "2026-12" }).quitacoes[0].id, "t");
});

test("juros somados ao saldo continuam contados como juros", () => {
  // B paga 400,00 por mês, menos que os juros (1.000,00 x 50% = 500,00): o que falta entra no saldo
  const ds = [nd("b", { saldoCent: 100000, taxaMes: 5000, forma: "parcela_fixa", parcelaCent: 40000 }), nd("z", { saldoCent: 200000 })];
  const p = simularPlano(ds, { orcamentoCent: 100000, estrategia: "manual", ordem: ["z", "b"], mesInicial: "2026-12" });
  assert.equal(p.viavel, true);
  assert.equal(p.pagoCent, 100000 + 200000 + p.jurosCent, "pago = dívidas + juros");
  assert.equal(soma(p.meses, "principalCent"), 300000, "principal = só as dívidas originais");
  assert.ok(p.meses.every((m) => m.pagoCent === m.jurosCent + m.principalCent));
});
