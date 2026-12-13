import test from "node:test";
import assert from "node:assert/strict";
import { dividir, juntar, mesclar, mesclarLista, ehParteValida } from "../../src/cofre/partes.mjs";

const t = (id, date, amount = 10) => ({ id, date, amount, desc: "x" });
const ids = (l) => l.map((x) => x.id).sort();

test("dividir separa os lançamentos por ano e juntar devolve os mesmos dados", () => {
  const dados = { tx: [t("a", "2025-03-01"), t("b", "2026-01-15"), t("c", "2025-12-31")], rec: [{ id: "r1" }], cards: [], purchases: [], debts: [{ id: "d1", saldoCent: 100 }], goal: 1000, sample: false };
  const partes = dividir(dados);
  assert.deepEqual(Object.keys(partes).sort(), ["geral", "lanc-2025", "lanc-2026"]);
  assert.deepEqual(ids(partes["lanc-2025"]), ["a", "c"]);
  assert.equal("tx" in partes.geral, false);
  const volta = juntar(partes);
  assert.deepEqual(ids(volta.tx), ["a", "b", "c"]);
  assert.deepEqual({ ...volta, tx: 0 }, { ...dados, tx: 0 });
  for (const n of Object.keys(partes)) assert.ok(ehParteValida(n));
  assert.equal(ehParteValida("chaves"), false);
});

test("dividir e juntar aguentam dados vazios ou incompletos", () => {
  assert.deepEqual(juntar(dividir({})), { tx: [] });
  assert.deepEqual(juntar(dividir(undefined)), { tx: [] });
  assert.deepEqual(juntar({}), { tx: [] });
  assert.deepEqual(Object.keys(dividir({ tx: [{ id: "z" }] })), ["geral", "lanc-0000"]);
});

test("mesclarLista: cada aparelho cria um item, os dois ficam", () => {
  const base = [t("a", "2026-01-01")];
  assert.deepEqual(ids(mesclarLista(base, [...base, t("b", "2026-01-02")], [...base, t("c", "2026-01-03")])), ["a", "b", "c"]);
});

test("mesclarLista: apagado aqui continua apagado; apagado lá some daqui", () => {
  const a = t("a", "2026-01-01"), b = t("b", "2026-01-02");
  assert.deepEqual(ids(mesclarLista([a, b], [a], [a, b])), ["a"]);
  assert.deepEqual(ids(mesclarLista([a, b], [a, b], [b])), ["b"]);
});

test("mesclarLista: alteração aqui vence a versão antiga da nuvem; alteração lá chega aqui", () => {
  const a = t("a", "2026-01-01", 10);
  const aqui = mesclarLista([a], [{ ...a, amount: 99 }], [a]);
  assert.equal(aqui[0].amount, 99);
  const la = mesclarLista([a], [a], [{ ...a, amount: 55 }]);
  assert.equal(la[0].amount, 55);
});

test("mesclarLista: se um lado apaga e o outro altera, a alteração é preservada", () => {
  const a = t("a", "2026-01-01", 10);
  assert.equal(mesclarLista([a], [{ ...a, amount: 99 }], [])[0].amount, 99);   // apagado lá, alterado aqui
  assert.equal(mesclarLista([a], [], [{ ...a, amount: 55 }])[0].amount, 55);   // apagado aqui, alterado lá
});

test("mesclarLista: primeira sincronização (sem base) une os dois lados", () => {
  assert.deepEqual(ids(mesclarLista(undefined, [t("a", "2026-01-01")], [t("b", "2026-01-01")])), ["a", "b"]);
});

test("mesclar no objeto geral: listas por id, valores simples pelo que mudou", () => {
  const base = { goal: 1000, sample: true, debts: [{ id: "d1", saldoCent: 500 }], cards: [] };
  const local = { goal: 1500, sample: true, debts: [{ id: "d1", saldoCent: 500 }, { id: "d2", saldoCent: 70 }], cards: [] };
  const nuvem = { goal: 1000, sample: false, debts: [{ id: "d1", saldoCent: 300 }], cards: [{ id: "c1" }] };
  const m = mesclar(base, local, nuvem);
  assert.equal(m.goal, 1500);                 // mudou aqui
  assert.equal(m.sample, false);              // mudou lá
  assert.deepEqual(m.debts, [{ id: "d1", saldoCent: 300 }, { id: "d2", saldoCent: 70 }]);
  assert.deepEqual(m.cards, [{ id: "c1" }]);
});

test("mesclar: campo novo de uma versão mais recente do app não se perde", () => {
  const m = mesclar({ goal: 1 }, { goal: 1 }, { goal: 1, debts: [{ id: "d1" }] });
  assert.deepEqual(m.debts, [{ id: "d1" }]);
  const m2 = mesclar({ goal: 1 }, { goal: 1, debts: [{ id: "d9" }] }, { goal: 2 });
  assert.deepEqual(m2, { goal: 2, debts: [{ id: "d9" }] });
});

test("mesclar não altera as entradas e lida com lados ausentes", () => {
  const base = [t("a", "2026-01-01")], local = [t("a", "2026-01-01"), t("b", "2026-01-01")], nuvem = [t("a", "2026-01-01")];
  const copia = JSON.stringify([base, local, nuvem]);
  mesclar(base, local, nuvem);
  assert.equal(JSON.stringify([base, local, nuvem]), copia);
  assert.deepEqual(mesclar(undefined, local, undefined), local);
  assert.deepEqual(mesclar(undefined, undefined, nuvem), nuvem);
});
