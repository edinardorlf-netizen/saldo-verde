import test from "node:test";
import assert from "node:assert/strict";
import { lerCentavos, lerTaxa, formatarCentavos, centavosParaCampo, formatarTaxa, taxaParaCampo, porTaxa, somar } from "../../src/dividas/motor/dinheiro.mjs";

test("lerCentavos entende o jeito brasileiro de escrever valores", () => {
  assert.equal(lerCentavos("1.234,56"), 123456);
  assert.equal(lerCentavos("R$ 50"), 5000);
  assert.equal(lerCentavos("50,"), 5000);
  assert.equal(lerCentavos("0,07"), 7);
  assert.equal(lerCentavos(",5"), 50);
  assert.equal(lerCentavos("1234.56"), 123456);
  assert.equal(lerCentavos(19.9), 1990);
  assert.equal(lerCentavos("-10,00"), -1000);
});

test("lerCentavos não erra em valores que quebram em ponto flutuante", () => {
  assert.equal(lerCentavos("1,005"), 101);
  assert.equal(lerCentavos("0,29"), 29);
  assert.equal(lerCentavos("1,15"), 115);
  assert.equal(lerCentavos("4,35"), 435);
  assert.equal(lerCentavos("9.999.999,99"), 999999999);
});

test("lerCentavos recusa texto que não é valor", () => {
  for (const ruim of ["", "abc", "1,2,3", null, undefined, NaN, Infinity]) assert.ok(Number.isNaN(lerCentavos(ruim)), String(ruim));
});

test("lerTaxa devolve centésimos de ponto percentual", () => {
  assert.equal(lerTaxa("3,5"), 350);
  assert.equal(lerTaxa("3.5%"), 350);
  assert.equal(lerTaxa("12"), 1200);
  assert.equal(lerTaxa("1,99"), 199);
  assert.ok(Number.isNaN(lerTaxa("-1")));
  assert.ok(Number.isNaN(lerTaxa("")));
});

test("formatação em reais e em percentual", () => {
  assert.equal(formatarCentavos(123456), "R$ 1.234,56");
  assert.equal(formatarCentavos(5), "R$ 0,05");
  assert.equal(formatarCentavos(0), "R$ 0,00");
  assert.equal(formatarCentavos(-150000000), "-R$ 1.500.000,00");
  assert.equal(centavosParaCampo(123456), "1234,56");
  assert.equal(centavosParaCampo(""), "");
  assert.equal(formatarTaxa(350), "3,5%");
  assert.equal(formatarTaxa(300), "3%");
  assert.equal(formatarTaxa(199), "1,99%");
  assert.equal(formatarTaxa(5), "0,05%");
  assert.equal(taxaParaCampo(350), "3,5");
  assert.equal(taxaParaCampo(0), "");
});

test("ler e formatar são inversos", () => {
  for (const c of [0, 1, 99, 100, 101, 123456, 99999999]) assert.equal(lerCentavos(centavosParaCampo(c)), c);
  for (const t of [1, 50, 199, 350, 1200]) assert.equal(lerTaxa(taxaParaCampo(t)), t);
});

test("porTaxa calcula juros em centavos inteiros, meio centavo para cima", () => {
  assert.equal(porTaxa(100000, 350), 3500);
  assert.equal(porTaxa(500000, 500), 25000);
  assert.equal(porTaxa(333, 100), 3);      // 3,33 centavos
  assert.equal(porTaxa(350, 100), 4);      // 3,5 centavos → 4
  assert.equal(porTaxa(349, 100), 3);
  assert.equal(porTaxa(1, 1), 0);
  assert.equal(porTaxa(0, 999), 0);
  assert.equal(porTaxa(-100000, 350), -3500);
  assert.equal(porTaxa(900000000000, 1599), 143910000000); // valor grande, sem perder precisão
  assert.ok(Number.isInteger(porTaxa(123457, 389)));
});

test("somar soma centavos sem resíduo", () => {
  assert.equal(somar([10, 20, 30]), 60);
  assert.equal(somar(Array(1000).fill(1)), 1000);
  assert.equal(somar([]), 0);
});
