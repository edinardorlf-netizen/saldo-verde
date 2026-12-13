import test from "node:test";
import assert from "node:assert/strict";
import {
  TIPOS_INV, taxaMesDe, validarInvestimento, normalizarInvestimento, movimentar, resumoCarteira,
  projetar, mesesParaMeta, aporteNecessario, validarMeta, normalizarMeta, jaTemParaMeta, analisarMeta, excluirMeta, somaMes, mesesEntre,
} from "../../src/investimentos/motor/investimentos.mjs";

const HOJE = "2026-12-13";
const inv = (extra = {}, id = "i1") => normalizarInvestimento({ nome: "Reserva", tipo: "renda_fixa", valorCent: 100000, ...extra }, { id, hoje: HOJE });
const meta = (extra = {}, id = "m1") => normalizarMeta({ nome: "Viagem", alvoCent: 1200000, ...extra }, { id, hoje: HOJE });

test("taxa ao mês equivalente à taxa ao ano", () => {
  assert.equal(taxaMesDe(0), 0);
  assert.ok(Math.abs(Math.pow(1 + taxaMesDe(1200), 12) - 1.12) < 1e-12);
});

test("meses: soma e diferença atravessam o ano", () => {
  assert.equal(somaMes("2026-12", 1), "2027-01");
  assert.equal(somaMes("2026-12", 13), "2028-01");
  assert.equal(mesesEntre("2026-12", "2028-01"), 13);
});

test("investimento: validação e formato guardado", () => {
  assert.deepEqual(validarInvestimento({ nome: "A", tipo: "tesouro", valorCent: 0 }), {});
  assert.ok(validarInvestimento({ nome: " ", tipo: "tesouro", valorCent: 1 }).nome);
  assert.ok(validarInvestimento({ nome: "A", tipo: "x", valorCent: 1 }).tipo);
  assert.ok(validarInvestimento({ nome: "A", tipo: "tesouro", valorCent: NaN }).valorCent);
  assert.ok(validarInvestimento({ nome: "A", tipo: "tesouro", valorCent: 1, aplicadoCent: -1 }).aplicadoCent);
  assert.ok(validarInvestimento({ nome: "A", tipo: "tesouro", valorCent: 1, taxaAno: 200000 }).taxaAno);
  assert.equal(inv().aplicadoCent, 100000, "sem informar, o aplicado é o valor de hoje");
  assert.equal(inv({ aplicadoCent: 90000 }).aplicadoCent, 90000);
  assert.equal(inv({ aplicadoCent: 0 }).aplicadoCent, 0);
  const editado = normalizarInvestimento({ ...inv(), nome: "Novo" }, { hoje: "2027-01-01", anterior: inv() });
  assert.equal(editado.id, "i1");
  assert.equal(editado.criadoEm, HOJE);
  assert.ok(TIPOS_INV.length >= 6);
});

test("aporte e resgate mudam o valor e o aplicado", () => {
  const a = movimentar(inv({ valorCent: 110000, aplicadoCent: 100000 }), 50000);
  assert.deepEqual([a.valorCent, a.aplicadoCent], [160000, 150000]);
  const r = movimentar(a, -200000);
  assert.deepEqual([r.valorCent, r.aplicadoCent], [0, 0]);
});

test("carteira: total, aplicado, rendimento e divisão por tipo", () => {
  const r = resumoCarteira([inv({ valorCent: 110000, aplicadoCent: 100000 }), inv({ tipo: "acoes", valorCent: 30000, aplicadoCent: 40000 }, "i2"), inv({ valorCent: 60000 }, "i3")]);
  assert.equal(r.totalCent, 200000);
  assert.equal(r.aplicadoCent, 200000);
  assert.equal(r.rendimentoCent, 0);
  assert.equal(r.rendimentoPct, 0);
  assert.deepEqual(r.porTipo, [{ tipo: "renda_fixa", valorCent: 170000, pct: 85 }, { tipo: "acoes", valorCent: 30000, pct: 15 }]);
  assert.deepEqual(resumoCarteira([]), { quantidade: 0, totalCent: 0, aplicadoCent: 0, rendimentoCent: 0, rendimentoPct: null, porTipo: [] });
  assert.equal(resumoCarteira([inv({ valorCent: 110000, aplicadoCent: 100000 })]).rendimentoPct, 10);
});

test("projeção sem rendimento é soma simples", () => {
  assert.deepEqual(projetar(100000, 50000, 0, 10), { saldoCent: 600000, aportadoCent: 500000, rendimentoCent: 0 });
  assert.deepEqual(projetar(100000, 0, 0, 0), { saldoCent: 100000, aportadoCent: 0, rendimentoCent: 0 });
});

test("projeção com rendimento: 12% ao ano rende 12% em 12 meses", () => {
  const p = projetar(1000000, 0, 1200, 12);
  assert.ok(Math.abs(p.saldoCent - 1120000) <= 12, `saldo ${p.saldoCent}`);
  assert.equal(p.rendimentoCent, p.saldoCent - 1000000);
  const comAporte = projetar(0, 100000, 1200, 12);
  assert.ok(comAporte.saldoCent > 1200000 && comAporte.saldoCent < 1280000);
  assert.equal(comAporte.aportadoCent, 1200000);
});

test("tempo para a meta", () => {
  assert.equal(mesesParaMeta(0, 100000, 0, 1200000), 12);
  assert.equal(mesesParaMeta(0, 100000, 0, 1200001), 13);
  assert.equal(mesesParaMeta(1200000, 0, 0, 1200000), 0, "já chegou");
  assert.equal(mesesParaMeta(0, 0, 1200, 1200000), null, "sem dinheiro e sem aporte não chega");
  assert.equal(mesesParaMeta(100000, 0, 0, 1200000), null, "parado e sem rendimento não chega");
  assert.ok(mesesParaMeta(0, 100000, 1200, 2400000) < 24, "com rendimento chega antes");
  const soRendendo = mesesParaMeta(1000000, 0, 1200, 1120000);
  assert.ok(soRendendo === 12 || soRendendo === 13);
  assert.equal(mesesParaMeta(0, 1, 0, 100000000), null, "mais de 100 anos");
});

test("aporte necessário é o menor valor que chega no prazo", () => {
  assert.equal(aporteNecessario(0, 1200000, 12, 0), 100000);
  assert.equal(aporteNecessario(0, 1200001, 12, 0), 100001);
  assert.equal(aporteNecessario(600000, 1200000, 12, 0), 50000);
  assert.equal(aporteNecessario(1200000, 1200000, 12, 0), 0);
  assert.equal(aporteNecessario(0, 1200000, 0, 0), null);
  const a = aporteNecessario(200000, 5000000, 36, 1000);
  assert.ok(projetar(200000, a, 1000, 36).saldoCent >= 5000000);
  assert.ok(projetar(200000, a - 1, 1000, 36).saldoCent < 5000000);
  assert.ok(a < Math.ceil((5000000 - 200000) / 36), "com rendimento precisa de menos");
});

test("meta: validação e formato guardado", () => {
  assert.deepEqual(validarMeta({ nome: "Casa", alvoCent: 100 }, HOJE), {});
  assert.ok(validarMeta({ nome: "", alvoCent: 100 }, HOJE).nome);
  assert.ok(validarMeta({ nome: "Casa", alvoCent: 0 }, HOJE).alvoCent);
  assert.ok(validarMeta({ nome: "Casa", alvoCent: 100, aporteMesCent: -5 }, HOJE).aporteMesCent);
  assert.ok(validarMeta({ nome: "Casa", alvoCent: 100, prazo: "2026-12" }, HOJE).prazo, "mês atual não vale");
  assert.ok(validarMeta({ nome: "Casa", alvoCent: 100, prazo: "2026-13" }, HOJE).prazo);
  assert.deepEqual(validarMeta({ nome: "Casa", alvoCent: 100, prazo: "2027-01" }, HOJE), {});
  assert.deepEqual(meta(), { id: "m1", nome: "Viagem", alvoCent: 1200000, guardadoCent: 0, aporteMesCent: 0, taxaAno: 0, prazo: "", criadoEm: HOJE });
});

test("meta: o que já tem soma o guardado e os investimentos ligados", () => {
  const m = meta({ guardadoCent: 50000 });
  const lista = [inv({ metaId: "m1" }), inv({ metaId: "outra" }, "i2"), inv({}, "i3")];
  assert.equal(jaTemParaMeta(m, lista), 150000);
});

test("análise da meta: tempo, chegada e quanto falta", () => {
  const a = analisarMeta(meta({ aporteMesCent: 100000 }), [inv({ valorCent: 200000, metaId: "m1" })], HOJE);
  assert.equal(a.jaTemCent, 200000);
  assert.equal(a.faltaCent, 1000000);
  assert.equal(a.pct, 16);
  assert.equal(a.meses, 10);
  assert.equal(a.mesChegada, "2027-10");
  assert.equal(a.aportarAteLaCent, 1000000);
  assert.equal(a.rendimentoAteLaCent, 0);
  assert.equal(a.prazo, null);
});

test("análise com prazo: quanto investir por mês e se está no ritmo", () => {
  const atrasada = analisarMeta(meta({ aporteMesCent: 50000, prazo: "2027-12" }), [], HOJE);
  assert.equal(atrasada.meses, 24);
  assert.deepEqual(atrasada.prazo, { mes: "2027-12", meses: 12, aporteNecessarioCent: 100000, noPrazo: false, diferencaCent: 50000 });
  const noRitmo = analisarMeta(meta({ aporteMesCent: 120000, prazo: "2027-12" }), [], HOJE);
  assert.equal(noRitmo.prazo.noPrazo, true);
  assert.equal(noRitmo.prazo.diferencaCent, -20000);
});

test("análise: meta atingida e meta sem plano", () => {
  const ok = analisarMeta(meta({ guardadoCent: 1300000 }), [], HOJE);
  assert.deepEqual([ok.atingida, ok.pct, ok.meses, ok.faltaCent], [true, 100, 0, 0]);
  const parada = analisarMeta(meta(), [], HOJE);
  assert.deepEqual([parada.meses, parada.mesChegada, parada.aportarAteLaCent], [null, null, null]);
});

test("excluir meta solta os investimentos ligados", () => {
  const d = excluirMeta({ goals: [meta(), meta({}, "m2")], invest: [inv({ metaId: "m1" }), inv({ metaId: "m2" }, "i2")], tx: [] }, "m1");
  assert.deepEqual(d.goals.map((m) => m.id), ["m2"]);
  assert.deepEqual(d.invest.map((i) => i.metaId), [null, "m2"]);
});

test("investimentos x dívidas: patrimônio e taxas lado a lado", async () => {
  const { compararComDividas } = await import("../../src/investimentos/motor/investimentos.mjs");
  const dividas = [
    { credor: "Credor A", saldoCent: 500000, taxaMes: 500, situacao: "em_dia" },
    { credor: "Credor B", saldoCent: 300000, taxaMes: 1250, situacao: "atrasada" },
    { credor: "Credor C", saldoCent: 0, taxaMes: 9000, situacao: "quitada" },
  ];
  const c = compararComDividas([inv({ valorCent: 600000, taxaAno: 1200 }), inv({ valorCent: 100000 }, "i2")], dividas);
  assert.equal(c.totalInvCent, 700000);
  assert.equal(c.totalDividasCent, 800000);
  assert.equal(c.patrimonioCent, -100000);
  assert.deepEqual(c.divida, { credor: "Credor B", taxaMes: 1250, custoPorMilCent: 12500 });
  assert.deepEqual(c.rendimento, { taxaMes: 95, rendePorMilCent: 949 });
  const vazio = compararComDividas([], []);
  assert.deepEqual([vazio.patrimonioCent, vazio.divida, vazio.rendimento], [0, null, null]);
});

/* ---------- aportes e resgates no mês · patrimônio ---------- */
import { registrarMovimento, desfazerMovimento, movimentosDoMes, retrato, registrarRetrato, evolucaoDoPatrimonio } from "../../src/investimentos/motor/investimentos.mjs";

const DADOS = () => ({ tx: [{ id: "t0", type: "gasto", amount: 10, date: "2026-12-01" }], invest: [{ id: "i1", nome: "Reserva", tipo: "renda_fixa", valorCent: 100000, aplicadoCent: 90000 }] });

test("aporte vira lançamento do tipo invest e soma no investimento", () => {
  const d = registrarMovimento(DADOS(), "i1", 25050, { txId: "m1", hoje: "2026-12-13" });
  assert.deepEqual([d.invest[0].valorCent, d.invest[0].aplicadoCent], [125050, 115050]);
  assert.deepEqual(d.tx[1], { id: "m1", type: "invest", dir: "aporte", desc: "Aporte em Reserva", amount: 250.5, cat: "investimentos", date: "2026-12-13", status: "pago", invId: "i1", invMoveCent: 25050 });
});

test("resgate é limitado ao que existe; movimento zero ou sem investimento não faz nada", () => {
  const d = registrarMovimento(DADOS(), "i1", -500000, { txId: "m1", hoje: "2026-12-13" });
  assert.equal(d.invest[0].valorCent, 0);
  assert.deepEqual([d.tx[1].dir, d.tx[1].amount, d.tx[1].invMoveCent, d.tx[1].desc], ["resgate", 1000, -100000, "Resgate de Reserva"]);
  const base = DADOS();
  assert.equal(registrarMovimento(base, "i1", 0, {}), base);
  assert.equal(registrarMovimento(base, "nada", 100, {}), base);
});

test("desfazer devolve o investimento e apaga o lançamento", () => {
  const antes = DADOS();
  const d = desfazerMovimento(registrarMovimento(antes, "i1", -30000, { txId: "m1", hoje: "2026-12-13" }), "m1");
  assert.deepEqual(d, antes);
  assert.equal(desfazerMovimento(antes, "t0"), antes, "não mexe em lançamento comum");
  const semInv = { ...registrarMovimento(antes, "i1", 100, { txId: "m2", hoje: "2026-12-13" }), invest: [] };
  assert.deepEqual(desfazerMovimento(semInv, "m2").tx.map((t) => t.id), ["t0"], "investimento apagado: só remove o lançamento");
});

test("movimentos do mês", () => {
  let d = registrarMovimento(DADOS(), "i1", 50000, { txId: "a", hoje: "2026-12-02" });
  d = registrarMovimento(d, "i1", -20000, { txId: "b", hoje: "2026-12-03" });
  assert.deepEqual(movimentosDoMes(d.tx), { aportesCent: 50000, resgatesCent: 20000, liquidoCent: 30000 });
  assert.deepEqual(movimentosDoMes([]), { aportesCent: 0, resgatesCent: 0, liquidoCent: 0 });
});

test("retrato: soma investimentos e dívidas abertas que não são exemplo", () => {
  const r = retrato([{ valorCent: 100 }, { valorCent: 250 }], [{ saldoCent: 70, situacao: "em_dia" }, { saldoCent: 999, situacao: "quitada" }, { saldoCent: 999, situacao: "em_dia", exemplo: true }]);
  assert.deepEqual(r, { investCent: 350, dividasCent: 70 });
});

test("registrar retrato: cria, atualiza o mês e não regrava se igual", () => {
  assert.deepEqual(registrarRetrato(undefined, "2026-12", { investCent: 0, dividasCent: 0 }), [], "não começa vazio");
  const h1 = registrarRetrato([], "2026-12", { investCent: 100, dividasCent: 40 });
  assert.deepEqual(h1, [{ id: "2026-12", investCent: 100, dividasCent: 40 }]);
  assert.equal(registrarRetrato(h1, "2026-12", { investCent: 100, dividasCent: 40 }), h1);
  const h2 = registrarRetrato(h1, "2026-12", { investCent: 150, dividasCent: 40 });
  assert.deepEqual(h2, [{ id: "2026-12", investCent: 150, dividasCent: 40 }]);
  assert.deepEqual(registrarRetrato(h2, "2026-12", { investCent: 0, dividasCent: 0 }), [], "único mês zerado some");
  const h3 = registrarRetrato(h2, "2027-01", { investCent: 0, dividasCent: 0 });
  assert.equal(h3.length, 2, "depois de começar, registra até o zero");
});

test("evolução: em ordem, com líquido e variação", () => {
  const e = evolucaoDoPatrimonio([{ id: "2027-01", investCent: 300, dividasCent: 100 }, { id: "2026-12", investCent: 100, dividasCent: 400 }]);
  assert.deepEqual(e, [
    { mes: "2026-12", investCent: 100, dividasCent: 400, liquidoCent: -300, variacaoCent: null },
    { mes: "2027-01", investCent: 300, dividasCent: 100, liquidoCent: 200, variacaoCent: 500 },
  ]);
  assert.equal(evolucaoDoPatrimonio(Array.from({ length: 15 }, (_, i) => ({ id: `20${10 + i}-01`, investCent: i, dividasCent: 0 }))).length, 12);
});
