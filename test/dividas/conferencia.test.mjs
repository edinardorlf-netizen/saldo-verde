import test from "node:test";
import assert from "node:assert/strict";
import { ITENS, marcarItem, progressoDaConferencia } from "../../src/dividas/motor/conferencia.mjs";
import { TIPOS } from "../../src/dividas/motor/dividas.mjs";

test("os oito itens do brief, cada um com explicação e tipo válido", () => {
  assert.deepEqual(ITENS.map((i) => i.id), ["registrato", "serasa_spc", "extratos", "pix", "whatsapp", "negocio_fechado", "avalista", "familia"]);
  for (const i of ITENS) {
    assert.ok(i.nome && i.como.length > 20);
    assert.ok(TIPOS.some((t) => t.id === i.tipo), i.id);
  }
});

test("marcar, trocar e limpar", () => {
  let e = marcarItem(undefined, "pix", "nada");
  assert.deepEqual(e, { pix: "nada" });
  e = marcarItem(e, "pix", "achei");
  assert.deepEqual(e, { pix: "achei" });
  assert.deepEqual(marcarItem(e, "pix", null), {});
  assert.deepEqual(marcarItem(e, "inexistente", "nada"), { pix: "achei" });
  const original = { pix: "nada" };
  marcarItem(original, "pix", "achei");
  assert.deepEqual(original, { pix: "nada" }, "não altera o estado recebido");
});

test("progresso", () => {
  assert.deepEqual(progressoDaConferencia(null), { total: 8, feitos: 0, faltam: 8, achei: 0, pct: 0, completo: false });
  const p = progressoDaConferencia({ pix: "achei", familia: "nada", lixo: "nada", extratos: "x" });
  assert.deepEqual([p.feitos, p.faltam, p.achei, p.pct], [2, 6, 1, 25]);
  const tudo = Object.fromEntries(ITENS.map((i) => [i.id, "nada"]));
  assert.equal(progressoDaConferencia(tudo).completo, true);
});
