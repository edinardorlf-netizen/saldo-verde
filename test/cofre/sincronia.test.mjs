import test from "node:test";
import assert from "node:assert/strict";
import { criarCofre, abrirComSenha } from "../../src/cofre/cofre.mjs";
import { criarSincronia } from "../../src/cofre/sincronia.mjs";

const UID = "usuario-1";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/* Nuvem de mentira que aplica a mesma regra do banco: criar com rev 1, atualizar só com rev = anterior + 1. */
function nuvemFalsa() {
  const docs = new Map(); const ouvintes = new Set();
  const n = {
    docs, fora: false, gravacoes: 0,
    paraAparelho() {
      return {
        async listar() { if (n.fora) throw new Error("rede"); return [...docs].map(([nome, d]) => ({ nome, ...d })); },
        async ler(nome) { if (n.fora) throw new Error("rede"); return docs.has(nome) ? { ...docs.get(nome) } : null; },
        async gravar(nome, d) {
          if (n.fora) throw new Error("rede");
          const atual = docs.get(nome);
          if (atual ? d.rev !== atual.rev + 1 : d.rev !== 1) throw Object.assign(new Error("recusado"), { conflito: true });
          assert.deepEqual(Object.keys(d).sort(), ["atualizado_em", "ct", "iv", "rev", "v"]);   // só o que a regra do banco aceita
          docs.set(nome, { ...d }); n.gravacoes++;
          queueMicrotask(() => ouvintes.forEach((cb) => cb([{ nome, ...d }])));
        },
        ouvir(cb) { ouvintes.add(cb); return () => ouvintes.delete(cb); },
      };
    },
  };
  return n;
}
function cacheFalso() { let v = null; return { ler: () => (v ? JSON.parse(v) : null), gravar: (o) => { v = JSON.stringify(o); }, apagar: () => { v = null; }, bruto: () => v }; }

let COFRE;
test.before(async () => { COFRE = await criarCofre("senha", UID, { iteracoes: 1000 }); });
const chave = () => abrirComSenha(COFRE.chaves, "senha", UID);

async function aparelho(nuvem, cache = cacheFalso(), inicial = () => ({ tx: [], debts: [], goal: 1000 })) {
  const a = { cache, recebidos: [], estados: [] };
  a.s = criarSincronia({ uid: UID, chave: await chave(), nuvem: nuvem.paraAparelho(), cache, aoMudar: (d) => a.recebidos.push(d), aoEstado: (e) => a.estados.push(e), prazoMs: 300, novaTentativaMs: 100000 });
  a.inicio = await a.s.iniciar(inicial);
  return a;
}
const ids = (l) => (l || []).map((x) => x.id).sort();

test("conta nova: os dados do aparelho sobem cifrados", async () => {
  const nuvem = nuvemFalsa();
  const a = await aparelho(nuvem, cacheFalso(), () => ({ tx: [{ id: "t1", date: "2026-05-01", desc: "Mercado do Credor A", amount: 12.5 }], debts: [{ id: "d1", credor: "Credor A", saldoCent: 500000 }], goal: 1000 }));
  assert.equal(a.inicio.nova, true);
  assert.equal(await a.s.descarregar(), true);
  assert.deepEqual([...nuvem.docs.keys()].sort(), ["geral", "lanc-2026"]);
  const tudo = JSON.stringify([...nuvem.docs]) + a.cache.bruto();
  for (const s of ["Credor A", "Mercado", "500000", "saldoCent"]) assert.ok(!tudo.includes(s), s);
  assert.equal(a.s.estado(), "salvo");
  a.s.parar();
});

test("um segundo aparelho baixa os mesmos dados", async () => {
  const nuvem = nuvemFalsa();
  const a = await aparelho(nuvem, cacheFalso(), () => ({ tx: [{ id: "t1", date: "2026-05-01" }], debts: [{ id: "d1" }], goal: 7 }));
  await a.s.descarregar();
  const b = await aparelho(nuvem, cacheFalso(), () => { throw new Error("não devia pedir dados iniciais"); });
  assert.equal(b.inicio.nova, false);
  assert.deepEqual(b.inicio.dados, { tx: [{ id: "t1", date: "2026-05-01" }], debts: [{ id: "d1" }], goal: 7 });
  a.s.parar(); b.s.parar();
});

test("mudança em um aparelho chega no outro em tempo real", async () => {
  const nuvem = nuvemFalsa();
  const a = await aparelho(nuvem); await a.s.descarregar();
  const b = await aparelho(nuvem);
  a.s.definir({ tx: [], debts: [{ id: "d1", saldoCent: 100 }], goal: 1000 }, { atrasoMs: 0 });
  await a.s.descarregar(); await espera(30);
  assert.deepEqual(b.recebidos.at(-1).debts, [{ id: "d1", saldoCent: 100 }]);
  assert.deepEqual(b.s.dados().debts, [{ id: "d1", saldoCent: 100 }]);
  a.s.parar(); b.s.parar();
});

test("dois aparelhos mudam ao mesmo tempo: nada se perde", async () => {
  const nuvem = nuvemFalsa();
  const a = await aparelho(nuvem); await a.s.descarregar();
  const b = await aparelho(nuvem);
  a.s.definir({ tx: [{ id: "ta", date: "2026-02-01" }], debts: [{ id: "da" }], goal: 1000 }, { atrasoMs: 0 });
  b.s.definir({ tx: [{ id: "tb", date: "2026-02-02" }], debts: [{ id: "db" }], goal: 2500 }, { atrasoMs: 0 });
  await Promise.all([a.s.descarregar(), b.s.descarregar()]);
  await espera(30); await a.s.descarregar(); await b.s.descarregar(); await espera(30);
  for (const x of [a, b]) {
    assert.deepEqual(ids(x.s.dados().tx), ["ta", "tb"]);
    assert.deepEqual(ids(x.s.dados().debts), ["da", "db"]);
    assert.equal(x.s.estado(), "salvo");
  }
  assert.equal(a.s.dados().goal, b.s.dados().goal);
  a.s.parar(); b.s.parar();
});

test("sem internet: guarda no aparelho, sobrevive a fechar o app e sobe quando a conexão volta", async () => {
  const nuvem = nuvemFalsa();
  const cache = cacheFalso();
  const a = await aparelho(nuvem, cache); await a.s.descarregar();
  nuvem.fora = true;
  a.s.definir({ tx: [{ id: "off", date: "2026-03-01" }], debts: [], goal: 1000 }, { atrasoMs: 0 });
  assert.equal(await a.s.descarregar(), false);
  assert.equal(a.s.estado(), "pendente");
  a.s.parar();                                           // fecha o app

  const a2 = await aparelho(nuvem, cache, () => { throw new Error("tinha cache"); });   // reabre, ainda sem internet
  assert.equal(a2.inicio.semInternet, true);
  assert.deepEqual(ids(a2.inicio.dados.tx), ["off"]);
  assert.equal(nuvem.docs.has("lanc-2026"), false);

  nuvem.fora = false;                                    // conexão voltou
  assert.equal(await a2.s.tentarDeNovo().then(() => a2.s.descarregar()), true);
  assert.equal(nuvem.docs.has("lanc-2026"), true);
  a2.s.parar();
});

test("mudanças feitas sem internet são mescladas com as que outro aparelho fez nesse meio-tempo", async () => {
  const nuvem = nuvemFalsa();
  const cacheA = cacheFalso();
  const a = await aparelho(nuvem, cacheA, () => ({ tx: [], debts: [{ id: "d1", saldoCent: 500 }], goal: 1000 })); await a.s.descarregar();
  const b = await aparelho(nuvem);
  a.s.parar();
  /* A fica offline e registra uma dívida nova; B altera a dívida existente e cria outra */
  nuvem.fora = true;
  const aOff = await aparelho(nuvem, cacheA);
  aOff.s.definir({ tx: [], debts: [{ id: "d1", saldoCent: 500 }, { id: "dA", saldoCent: 1 }], goal: 1000 }, { atrasoMs: 0 });
  await aOff.s.descarregar(); aOff.s.parar();
  nuvem.fora = false;
  b.s.definir({ tx: [], debts: [{ id: "d1", saldoCent: 300 }, { id: "dB", saldoCent: 2 }], goal: 1000 }, { atrasoMs: 0 });
  await b.s.descarregar();
  const aOn = await aparelho(nuvem, cacheA); await aOn.s.descarregar(); await espera(30); await b.s.descarregar();
  const esperado = [{ id: "d1", saldoCent: 300 }, { id: "dA", saldoCent: 1 }, { id: "dB", saldoCent: 2 }];
  const ordena = (l) => [...l].sort((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual(ordena(aOn.s.dados().debts), esperado);
  assert.deepEqual(ordena(b.s.dados().debts), esperado);
  aOn.s.parar(); b.s.parar();
});

test("primeiro acesso em aparelho novo sem internet avisa em vez de mostrar dados vazios", async () => {
  const nuvem = nuvemFalsa(); nuvem.fora = true;
  await assert.rejects(aparelho(nuvem), (e) => e.codigo === "sem_conexao");
});

test("apagar todos os lançamentos de um ano esvazia a parte na nuvem", async () => {
  const nuvem = nuvemFalsa();
  const a = await aparelho(nuvem, cacheFalso(), () => ({ tx: [{ id: "t1", date: "2025-01-01" }], goal: 1 })); await a.s.descarregar();
  a.s.definir({ tx: [], goal: 1 }, { atrasoMs: 0 }); await a.s.descarregar();
  const b = await aparelho(nuvem);
  assert.deepEqual(b.inicio.dados.tx, []);
  a.s.parar(); b.s.parar();
});

test("não regrava o que não mudou", async () => {
  const nuvem = nuvemFalsa();
  const a = await aparelho(nuvem, cacheFalso(), () => ({ tx: [{ id: "t1", date: "2025-01-01" }], goal: 1 })); await a.s.descarregar();
  const antes = nuvem.gravacoes;
  a.s.definir({ tx: [{ id: "t1", date: "2025-01-01" }], goal: 1 }, { atrasoMs: 0 }); await a.s.descarregar();
  assert.equal(nuvem.gravacoes, antes);
  a.s.definir({ tx: [{ id: "t1", date: "2025-01-01" }], goal: 2 }, { atrasoMs: 0 }); await a.s.descarregar();
  assert.equal(nuvem.gravacoes, antes + 1);            // só a parte "geral"
  a.s.parar();
});

test("cache de outra chave é descartado e os dados vêm da nuvem", async () => {
  const nuvem = nuvemFalsa();
  const a = await aparelho(nuvem, cacheFalso(), () => ({ tx: [], goal: 42 })); await a.s.descarregar(); a.s.parar();
  const outro = await criarCofre("x", UID, { iteracoes: 1000 });
  const cacheAlheio = cacheFalso();
  const s0 = criarSincronia({ uid: UID, chave: outro.chave, nuvem: nuvemFalsa().paraAparelho(), cache: cacheAlheio });
  await s0.iniciar(() => ({ tx: [], goal: 999 })); await s0.descarregar(); s0.parar();
  const b = await aparelho(nuvem, cacheAlheio);
  assert.equal(b.inicio.dados.goal, 42);
  b.s.parar();
});
