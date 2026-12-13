import test from "node:test";
import assert from "node:assert/strict";
import { normalizarDivida } from "../../src/dividas/motor/dividas.mjs";
import { excluirDividas } from "../../src/dividas/motor/pagamentos.mjs";
import { CANAIS, RESPOSTAS, validarRegistro, normalizarRegistro, historicoNeg, lembretesPendentes, marcarLembrete, aplicarAcordo, validarAcordo } from "../../src/dividas/motor/negociacoes.mjs";

const HOJE = "2026-12-13";
const div = (extra = {}, id = "a") => normalizarDivida({ credor: "Credor A", tipo: "banco", saldoCent: 500000, taxaMes: 500, forma: "so_juros", parcelaCent: 0, diaVenc: 10, situacao: "atrasada", titular: "eu", obs: "Contrato 123", ...extra }, { id, hoje: "2026-01-05" });
const reg = (extra = {}, id = "r1") => normalizarRegistro({ dividaId: "a", data: HOJE, quem: "eu", canal: "whatsapp", proposta: "Propus pagar à vista com desconto", resposta: "aguardando", ...extra }, { id });

test("listas de canais e respostas", () => {
  assert.ok(CANAIS.some((c) => c.id === "whatsapp"));
  assert.deepEqual(RESPOSTAS.map((r) => r.id), ["aguardando", "aceita", "recusada", "contraproposta"]);
});

test("validação do registro", () => {
  const ok = { dividaId: "a", data: HOJE, proposta: "x" };
  assert.deepEqual(validarRegistro(ok, HOJE), {});
  assert.ok(validarRegistro({ ...ok, data: "2026-12-14" }, HOJE).data);
  assert.ok(validarRegistro({ ...ok, proposta: " " }, HOJE).proposta);
  assert.ok(validarRegistro({ ...ok, valorCent: 0 }, HOJE).valorCent);
  assert.ok(validarRegistro({ ...ok, parcelas: 0 }, HOJE).parcelas);
  assert.ok(validarRegistro({ ...ok, lembrete: "2026-12-12" }, HOJE).lembrete, "lembrete antes do contato");
  assert.deepEqual(validarRegistro({ ...ok, lembrete: "2026-12-20", valorCent: 100, parcelas: 3 }, HOJE), {});
});

test("registro normalizado", () => {
  const r = reg({ canal: "x", quem: "?", resposta: "y", valorCent: "", parcelas: "", lembrete: "2026-12-20" });
  assert.deepEqual(r, { id: "r1", dividaId: "a", data: HOJE, quem: "eu", canal: "outro", proposta: "Propus pagar à vista com desconto", valorCent: null, parcelas: null, resposta: "aguardando", proximaAcao: "", lembrete: "2026-12-20", lembreteFeito: false });
  const feito = { ...r, lembreteFeito: true };
  assert.equal(normalizarRegistro({ ...feito, resposta: "aceita" }, { anterior: feito }).lembreteFeito, true, "mantém feito se a data não mudou");
  assert.equal(normalizarRegistro({ ...feito, lembrete: "2026-12-22" }, { anterior: feito }).lembreteFeito, false, "nova data volta a valer");
});

test("histórico por dívida, mais recente primeiro", () => {
  const l = [reg({ data: "2026-12-01" }, "1"), reg({ dividaId: "b" }, "2"), reg({ data: "2026-12-10" }, "3")];
  assert.deepEqual(historicoNeg(l, "a").map((r) => r.id), ["3", "1"]);
});

test("lembretes: atrasados, hoje e próximos 7 dias; ignora feitos e de dívidas apagadas", () => {
  const ds = [div()];
  const l = [
    reg({ data: "2026-12-01", lembrete: "2026-12-10" }, "atrasado"),
    reg({ lembrete: HOJE }, "hoje"),
    reg({ lembrete: "2026-12-20" }, "em7"),
    reg({ lembrete: "2026-12-21" }, "em8"),
    { ...reg({ lembrete: "2026-12-14" }, "feito"), lembreteFeito: true },
    reg({ dividaId: "sumiu", lembrete: HOJE }, "orfao"),
    reg({}, "sem"),
  ];
  const p = lembretesPendentes(l, ds, HOJE);
  assert.deepEqual(p.map((x) => [x.id, x.quando, x.dias]), [["atrasado", "atrasado", -3], ["hoje", "hoje", 0], ["em7", "em_breve", 7]]);
  assert.equal(p[0].credor, "Credor A");
  assert.deepEqual(lembretesPendentes(marcarLembrete(l, "hoje"), ds, HOJE).map((x) => x.id), ["atrasado", "em7"]);
  assert.equal(marcarLembrete(marcarLembrete(l, "hoje"), "hoje", false).find((x) => x.id === "hoje").lembreteFeito, false);
});

test("lembretes atravessam a virada do mês", () => {
  const p = lembretesPendentes([reg({ data: "2026-12-30", lembrete: "2027-01-02" })], [div()], "2026-12-30");
  assert.deepEqual(p.map((x) => x.dias), [3]);
});

test("acordo vira as novas condições da dívida", () => {
  const d = div();
  const n = aplicarAcordo(d, { valorCent: 300000, parcelas: 7, diaVenc: 15 }, { hoje: HOJE });
  assert.deepEqual([n.id, n.saldoCent, n.taxaMes, n.forma, n.parcelaCent, n.diaVenc, n.situacao], ["a", 300000, 0, "parcela_fixa", 42858, 15, "em_acordo"]);
  assert.equal(n.saldoInicialCent, 500000, "o progresso continua contando do valor original");
  assert.equal(n.criadoEm, "2026-01-05");
  assert.equal(n.obs, "Contrato 123\nAcordo em 13/12/2026: 7 parcelas.");
  const avista = aplicarAcordo(div({ diaVenc: null, forma: "sem_parcela" }), { valorCent: 200000, parcelas: 1 }, { hoje: HOJE });
  assert.deepEqual([avista.forma, avista.parcelaCent, avista.situacao], ["sem_parcela", 0, "em_acordo"]);
  assert.equal(aplicarAcordo(d, { valorCent: 300000, parcelas: 3, taxaMes: 150 }, { hoje: HOJE }).diaVenc, 10, "mantém o dia se não informar");
});

test("validação do acordo", () => {
  assert.deepEqual(validarAcordo(div(), { valorCent: 100, parcelas: 1 }), {});
  assert.ok(validarAcordo(div(), { valorCent: 0, parcelas: 1 }).valorCent);
  assert.ok(validarAcordo(div(), { valorCent: 100, parcelas: 0 }).parcelas);
  assert.ok(validarAcordo(div(), { valorCent: 100, parcelas: 2, diaVenc: 40 }).diaVenc);
  assert.ok(validarAcordo(div(), { valorCent: 100, parcelas: 2, taxaMes: -1 }).taxaMes);
});

test("excluir dívida leva junto as negociações", () => {
  const d = excluirDividas({ debts: [div(), div({}, "b")], debtPays: [], debtNegs: [reg(), reg({ dividaId: "b" }, "r2")] }, ["a"]);
  assert.deepEqual(d.debtNegs.map((r) => r.id), ["r2"]);
});

import { datasDeAviso } from "../../src/dividas/motor/negociacoes.mjs";

test("datas de aviso: só lembretes abertos, de hoje em diante, sem repetir", () => {
  const l = [
    reg({ data: "2026-12-01", lembrete: "2026-12-10" }, "passado"),
    reg({ lembrete: "2026-12-20" }, "a"),
    reg({ lembrete: "2026-12-20" }, "repetido"),
    reg({ lembrete: HOJE }, "hoje"),
    { ...reg({ lembrete: "2026-12-25" }, "feito"), lembreteFeito: true },
    reg({ dividaId: "sumiu", lembrete: "2026-12-26" }, "orfao"),
    reg({}, "sem"),
  ];
  assert.deepEqual(datasDeAviso(l, [div()], HOJE), [HOJE, "2026-12-20"]);
  assert.deepEqual(datasDeAviso(l, [div()], HOJE, 1), [HOJE]);
  assert.deepEqual(datasDeAviso(undefined, undefined, HOJE), []);
});
