import test from "node:test";
import assert from "node:assert/strict";
import { SENSIVEIS, gerarChaveGrupo, chaveValida, importarChaveGrupo, fechar, abrir, estaCifrado, temSensivel, montarLink, lerConvite } from "../../src/cofre/grupos.mjs";

const GID = "grupo1";

test("chave de grupo: 43 caracteres que cabem em link, sempre diferente", () => {
  const a = gerarChaveGrupo(), b = gerarChaveGrupo();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
  assert.equal(chaveValida(a), true);
  assert.equal(chaveValida("curta"), false);
  assert.equal(chaveValida(null), false);
});

test("despesa: campos sensíveis somem do documento e voltam ao abrir", async () => {
  const k = await importarChaveGrupo(gerarChaveGrupo());
  const d = { group_id: GID, description: "Mercado", amount: 152.4, category: "mercado", date: "2026-12-13", paid_by: "m1", for_member: null, split_mode: "igual", status: "pago", expense_splits: [{ member_id: "m1", amount: 76.2 }, { member_id: "m2", amount: 76.2 }], recurring_id: null, occurrence: null, created_by: "u1", created_at: "2026-12-13T10:00:00Z" };
  const f = await fechar("expenses", d, k, GID);
  assert.deepEqual(Object.keys(f).sort(), ["c", "created_at", "created_by", "group_id", "occurrence", "recurring_id"]);
  assert.equal(estaCifrado(f), true);
  const cru = JSON.stringify(f);
  for (const segredo of ["Mercado", "152.4", "mercado", "2026-12-13\"", "76.2", "m2"]) assert.equal(cru.includes(segredo), false, segredo);
  assert.deepEqual(await abrir("expenses", f, k, GID), d);
});

test("cada coleção protege o que identifica pessoas e valores", async () => {
  const k = await importarChaveGrupo(gerarChaveGrupo());
  const m = await fechar("members", { group_id: GID, user_id: "u1", name: "Pessoa A", role: "admin", is_child: false, share: 2, allowance: 50, created_at: "x" }, k, GID);
  assert.deepEqual(Object.keys(m).sort(), ["c", "created_at", "group_id", "is_child", "role", "user_id"]);
  const g = await fechar("groups", { name: "Casa", kind: "casa", emoji: "🏠", currency: "BRL", invite_code: "ABCD2345", archived: false, created_by: "u1", memberUids: ["u1"] }, k, GID);
  assert.equal("name" in g || "emoji" in g, false);
  assert.equal(g.invite_code, "ABCD2345");
  const r = await fechar("recurring", { group_id: GID, created_by: "u1", created_at: "x", description: "Aluguel", amount: 1000, day: 5, skipped: [], campo_novo: 1 }, k, GID);
  assert.deepEqual(Object.keys(r).sort(), ["c", "created_at", "created_by", "group_id"], "em contas fixas tudo que não é estrutura é cifrado");
  const s = await fechar("settlements", { group_id: GID, from_member: "m1", to_member: "m2", amount: 10, date: "2026-12-13", note: null, created_by: "u1", created_at: "x" }, k, GID);
  assert.deepEqual(Object.keys(s).sort(), ["c", "created_at", "created_by", "group_id"]);
  assert.ok(SENSIVEIS.invites.includes("nomes"));
});

test("documento de grupo antigo (sem pacote) passa direto", async () => {
  const k = await importarChaveGrupo(gerarChaveGrupo());
  const antigo = { group_id: GID, description: "Luz", amount: 80 };
  assert.equal(await abrir("expenses", antigo, k, GID), antigo);
  assert.equal(estaCifrado(antigo), false);
});

test("chave errada, outro grupo ou outra coleção não abrem", async () => {
  const k = await importarChaveGrupo(gerarChaveGrupo());
  const outra = await importarChaveGrupo(gerarChaveGrupo());
  const f = await fechar("expenses", { group_id: GID, description: "Mercado", amount: 1 }, k, GID);
  await assert.rejects(abrir("expenses", f, outra, GID));
  await assert.rejects(abrir("expenses", f, k, "outro-grupo"));
  await assert.rejects(abrir("settlements", f, k, GID));
  const mexido = { ...f, c: { ...f.c, ct: f.c.ct.slice(0, -4) + "AAAA" } };
  await assert.rejects(abrir("expenses", mexido, k, GID));
});

test("fechar de novo troca o pacote antigo e não guarda sobras legíveis", async () => {
  const k = await importarChaveGrupo(gerarChaveGrupo());
  const f1 = await fechar("members", { group_id: GID, name: "Pessoa A", share: 1 }, k, GID);
  const aberto = await abrir("members", f1, k, GID);
  const f2 = await fechar("members", { ...aberto, name: "Pessoa B", c: f1.c }, k, GID);
  assert.notEqual(f2.c.ct, f1.c.ct);
  assert.equal((await abrir("members", f2, k, GID)).name, "Pessoa B");
});

test("temSensivel diz se uma alteração mexe em campo protegido", () => {
  assert.equal(temSensivel("groups", { archived: true }), false);
  assert.equal(temSensivel("groups", { name: "x" }), true);
  assert.equal(temSensivel("members", { role: "admin" }), false);
  assert.equal(temSensivel("members", { share: 2 }), true);
  assert.equal(temSensivel("recurring", { skipped: [] }), true);
});

test("link de convite: a chave vai depois do #", () => {
  const k = gerarChaveGrupo();
  const link = montarLink("https://exemplo.test/app/", "ABCD2345", k);
  assert.equal(link, `https://exemplo.test/app/?convite=ABCD2345#k=${k}`);
  assert.equal(new URL(link).search, "?convite=ABCD2345", "o que vai ao servidor não tem a chave");
  assert.equal(montarLink("https://exemplo.test/", "ABCD2345", ""), "https://exemplo.test/?convite=ABCD2345");
});

test("ler convite: link, mensagem com link ou só o código", () => {
  const k = gerarChaveGrupo();
  const link = montarLink("https://exemplo.test/app/", "abcd2345", k);
  assert.deepEqual(lerConvite(link), { codigo: "ABCD2345", chave: k });
  assert.deepEqual(lerConvite(`Entre no grupo “Casa”. Abra o link: ${link} e pronto`), { codigo: "ABCD2345", chave: k });
  assert.deepEqual(lerConvite(" abcd2345 "), { codigo: "ABCD2345", chave: "" });
  assert.deepEqual(lerConvite("https://exemplo.test/?convite=ABCD2345"), { codigo: "ABCD2345", chave: "" });
  assert.deepEqual(lerConvite(""), { codigo: "", chave: "" });
  assert.deepEqual(lerConvite("texto qualquer sem convite"), { codigo: "", chave: "" });
});
