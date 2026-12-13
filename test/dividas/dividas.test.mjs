import test from "node:test";
import assert from "node:assert/strict";
import { validarDivida, normalizarDivida, jurosDoMes, custoMensal, resumo, ordenar, dividasDeExemplo, ativa, TIPOS, FORMAS, SITUACOES } from "../../src/dividas/motor/dividas.mjs";

const HOJE = "2026-12-13";
const boa = (extra = {}) => ({ credor: "Credor A", tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros", parcelaCent: 0, diaVenc: 10, situacao: "em_dia", titular: "eu", titularNome: "", obs: "", inicio: "2025-03-10", ...extra });
const nd = (extra, id = "x") => normalizarDivida(boa(extra), { id, hoje: HOJE });

test("uma dívida completa passa na validação", () => {
  assert.deepEqual(validarDivida(boa(), HOJE), {});
});

test("validação aponta cada campo com problema", () => {
  assert.ok(validarDivida(boa({ credor: "  " }), HOJE).credor);
  assert.ok(validarDivida(boa({ tipo: "x" }), HOJE).tipo);
  assert.ok(validarDivida(boa({ saldoCent: NaN }), HOJE).saldoCent);
  assert.ok(validarDivida(boa({ saldoCent: 0 }), HOJE).saldoCent);
  assert.ok(validarDivida(boa({ saldoCent: -5 }), HOJE).saldoCent);
  assert.ok(validarDivida(boa({ taxaMes: 10001 }), HOJE).taxaMes);
  assert.ok(validarDivida(boa({ forma: "parcela_fixa", parcelaCent: 0 }), HOJE).parcelaCent);
  assert.ok(validarDivida(boa({ diaVenc: 32 }), HOJE).diaVenc);
  assert.ok(validarDivida(boa({ situacao: "?" }), HOJE).situacao);
  assert.ok(validarDivida(boa({ titular: "outro", titularNome: "" }), HOJE).titularNome);
  assert.ok(validarDivida(boa({ inicio: "2026-02-30" }), HOJE).inicio);
  assert.ok(validarDivida(boa({ inicio: "2027-01-01" }), HOJE).inicio);
});

test("juros são opcionais, menos quando a forma é 'só juros' sem valor mensal", () => {
  assert.deepEqual(validarDivida(boa({ forma: "sem_parcela", taxaMes: "" }), HOJE), {});
  assert.ok(validarDivida(boa({ forma: "so_juros", taxaMes: 0, parcelaCent: 0 }), HOJE).taxaMes);
  assert.deepEqual(validarDivida(boa({ forma: "so_juros", taxaMes: 0, parcelaCent: 20000 }), HOJE), {});
});

test("dívida quitada pode ter saldo zero", () => {
  assert.deepEqual(validarDivida(boa({ saldoCent: 0, situacao: "quitada" }), HOJE), {});
});

test("normalizar limpa textos e zera o que não se aplica", () => {
  const d = normalizarDivida(boa({ credor: "  Credor A  ", forma: "sem_parcela", parcelaCent: 9999, diaVenc: 10, titular: "eu", titularNome: "Fulano" }), { id: "n1", hoje: HOJE });
  assert.equal(d.id, "n1");
  assert.equal(d.credor, "Credor A");
  assert.equal(d.parcelaCent, 0);
  assert.equal(d.diaVenc, null);
  assert.equal(d.titularNome, "");
  assert.equal(d.criadoEm, HOJE);
  assert.equal(d.saldoInicialCent, 500000);
  assert.equal(d.exemplo, false);
  for (const k of ["saldoCent", "saldoInicialCent", "taxaMes", "parcelaCent"]) assert.ok(Number.isInteger(d[k]), k);
});

test("ao editar, mantém id, data de cadastro e o maior saldo já visto como saldo inicial", () => {
  const antes = nd({}, "a1");
  const depois = normalizarDivida(boa({ saldoCent: 300000 }), { id: "outro", hoje: "2027-01-01", anterior: antes });
  assert.equal(depois.id, "a1");
  assert.equal(depois.criadoEm, HOJE);
  assert.equal(depois.saldoCent, 300000);
  assert.equal(depois.saldoInicialCent, 500000);
  const maior = normalizarDivida(boa({ saldoCent: 800000 }), { anterior: antes });
  assert.equal(maior.saldoInicialCent, 800000);
});

test("marcar como quitada zera o saldo", () => {
  const d = nd({ situacao: "quitada" });
  assert.equal(d.saldoCent, 0);
  assert.equal(ativa(d), false);
  assert.equal(jurosDoMes(d), 0);
  assert.equal(custoMensal(d), 0);
});

test("juros do mês: juros simples sobre o saldo", () => {
  assert.equal(jurosDoMes(nd({ saldoCent: 500000, taxaMes: 500 })), 25000);   // 5% de R$ 5.000 = R$ 250
  assert.equal(jurosDoMes(nd({ saldoCent: 123457, taxaMes: 389 })), 4802);    // 4.802,47… centavos
  assert.equal(jurosDoMes(nd({ taxaMes: 0, forma: "sem_parcela" })), 0);
});

test("custo mensal segue a forma de pagamento", () => {
  assert.equal(custoMensal(nd({ forma: "so_juros", saldoCent: 500000, taxaMes: 500 })), 25000);
  assert.equal(custoMensal(nd({ forma: "so_juros", taxaMes: 0, parcelaCent: 30000 })), 30000);
  assert.equal(custoMensal(nd({ forma: "parcela_fixa", parcelaCent: 68000 })), 68000);
  assert.equal(custoMensal(nd({ forma: "sem_parcela" })), 0);
  // última parcela: não cobra mais do que falta
  assert.equal(custoMensal(nd({ forma: "parcela_fixa", saldoCent: 10000, taxaMes: 500, parcelaCent: 68000 })), 10500);
});

test("resumo soma só as dívidas em aberto", () => {
  const lista = [
    nd({ saldoCent: 500000, taxaMes: 500, forma: "so_juros" }, "1"),
    nd({ saldoCent: 1280000, taxaMes: 389, forma: "parcela_fixa", parcelaCent: 68000 }, "2"),
    nd({ saldoCent: 342050, taxaMes: 1250, forma: "sem_parcela", situacao: "atrasada", titular: "outro", titularNome: "Pessoa de exemplo" }, "3"),
    nd({ situacao: "quitada" }, "4"),
  ];
  const r = resumo(lista);
  assert.equal(r.quantidade, 3);
  assert.equal(r.quitadas, 1);
  assert.equal(r.totalCent, 2122050);
  assert.equal(r.custoMensalCent, 25000 + 68000);
  assert.equal(r.jurosMesCent, 25000 + 49792 + 42756);
  assert.equal(r.atrasadas, 1);
  assert.equal(r.emNomeDeOutros, 1);
  assert.equal(r.emNomeDeOutrosCent, 342050);
  assert.deepEqual(resumo([]), { quantidade: 0, quitadas: 0, totalCent: 0, custoMensalCent: 0, jurosMesCent: 0, atrasadas: 0, emNomeDeOutros: 0, emNomeDeOutrosCent: 0 });
  assert.equal(resumo(undefined).totalCent, 0);
});

test("ordenar: atrasadas primeiro, maiores saldos antes, quitadas no fim; não altera a lista original", () => {
  const lista = [nd({ situacao: "quitada" }, "q"), nd({ saldoCent: 100 }, "p"), nd({ saldoCent: 900 }, "g"), nd({ saldoCent: 50, situacao: "atrasada" }, "a")];
  assert.deepEqual(ordenar(lista).map((d) => d.id), ["a", "g", "p", "q"]);
  assert.equal(lista[0].id, "q");
});

test("exemplos usam só nomes fictícios e são dívidas válidas", () => {
  const ex = dividasDeExemplo(HOJE);
  assert.ok(ex.length >= 2);
  for (const d of ex) {
    assert.match(d.credor, /^Credor [A-Z]$/);
    assert.equal(d.exemplo, true);
    assert.deepEqual(validarDivida(d, HOJE), {});
    assert.ok(TIPOS.some((t) => t.id === d.tipo) && FORMAS.some((f) => f.id === d.forma) && SITUACOES.some((s) => s.id === d.situacao));
  }
  assert.deepEqual(validarDivida(dividasDeExemplo("2026-01-01")[2], "2026-01-01"), {});
  assert.equal(new Set(ex.map((d) => d.id)).size, ex.length);
});
