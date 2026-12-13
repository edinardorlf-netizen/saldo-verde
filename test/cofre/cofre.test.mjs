import test from "node:test";
import assert from "node:assert/strict";
import {
  criarCofre, abrirComSenha, abrirComCodigo, trocarSenha, novoCodigoRecuperacao, cifrar, decifrar,
  gerarCodigoRecuperacao, limparCodigo, paraBase64, deBase64, ITERACOES, ErroCofre,
} from "../../src/cofre/cofre.mjs";

const RAPIDO = { iteracoes: 1000 }; /* só nos testes; o app usa ITERACOES */
const DONO = "usuario-1";
const DADOS = { debts: [{ credor: "Credor A", saldoCent: 500000 }], obs: "ação, coração, R$ 1.234,56 💚" };
const falha = (codigo) => (e) => e instanceof ErroCofre && e.codigo === codigo;

test("o padrão de proteção da senha segue a recomendação atual", () => {
  assert.ok(ITERACOES >= 600000);
});

test("cifrar e decifrar devolvem exatamente os mesmos dados", async () => {
  const { chave } = await criarCofre("senha-forte-1", DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  assert.deepEqual(await decifrar(chave, pacote, DONO, "dividas"), DADOS);
});

test("o que vai para a nuvem não contém nada legível", async () => {
  const senha = "senha-forte-1";
  const { chave, chaves, codigoRecuperacao } = await criarCofre(senha, DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  const naNuvem = JSON.stringify({ chaves, pacote });
  for (const segredo of ["Credor A", "500000", "coração", senha, codigoRecuperacao, codigoRecuperacao.replace(/-/g, "")]) assert.ok(!naNuvem.includes(segredo), segredo);
  const bytes = Buffer.from(deBase64(pacote.ct)).toString("latin1");
  assert.ok(!bytes.includes("Credor") && !bytes.includes("debts"));
});

test("cada gravação usa um embaralhamento diferente", async () => {
  const { chave } = await criarCofre("s", DONO, RAPIDO);
  const a = await cifrar(chave, DADOS, DONO, "dividas"), b = await cifrar(chave, DADOS, DONO, "dividas");
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ct, b.ct);
});

test("abre com a senha certa e recusa a senha errada", async () => {
  const { chave, chaves } = await criarCofre("senha-certa", DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  const reaberta = await abrirComSenha(chaves, "senha-certa", DONO);
  assert.deepEqual(await decifrar(reaberta, pacote, DONO, "dividas"), DADOS);
  await assert.rejects(abrirComSenha(chaves, "senha-errada", DONO), falha("senha_errada"));
  await assert.rejects(abrirComSenha(chaves, "", DONO), falha("senha_vazia"));
});

test("o código de recuperação abre o cofre, mesmo digitado de outro jeito", async () => {
  const { chave, chaves, codigoRecuperacao } = await criarCofre("s", DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  assert.match(codigoRecuperacao, /^([A-HJ-NP-Z2-9]{4}-){5}[A-HJ-NP-Z2-9]{4}$/);
  const digitado = codigoRecuperacao.toLowerCase().replace(/-/g, " ");
  assert.deepEqual(await decifrar(await abrirComCodigo(chaves, digitado, DONO), pacote, DONO, "dividas"), DADOS);
  await assert.rejects(abrirComCodigo(chaves, gerarCodigoRecuperacao(), DONO), falha("codigo_errado"));
  await assert.rejects(abrirComCodigo(chaves, "abc", DONO), falha("codigo_errado"));
});

test("a chave de dados não pode ser extraída do navegador", async () => {
  const { chave, chaves } = await criarCofre("s", DONO, RAPIDO);
  assert.equal(chave.extractable, false);
  assert.equal((await abrirComSenha(chaves, "s", DONO)).extractable, false);
  await assert.rejects(crypto.subtle.exportKey("raw", chave));
});

test("dados de um usuário não abrem para outro, nem com a mesma senha", async () => {
  const a = await criarCofre("mesma-senha", "usuario-a", RAPIDO);
  const b = await criarCofre("mesma-senha", "usuario-b", RAPIDO);
  const pacoteA = await cifrar(a.chave, DADOS, "usuario-a", "dividas");
  await assert.rejects(decifrar(b.chave, pacoteA, "usuario-b", "dividas"), falha("pacote_invalido"));
  await assert.rejects(decifrar(b.chave, pacoteA, "usuario-a", "dividas"), falha("pacote_invalido"));
  await assert.rejects(abrirComSenha(a.chaves, "mesma-senha", "usuario-b"), falha("senha_errada")); // cofre copiado para outra conta
  assert.notEqual(a.chaves.senha.sal, b.chaves.senha.sal);
});

test("pacote adulterado ou trocado de lugar é recusado", async () => {
  const { chave } = await criarCofre("s", DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  await assert.rejects(decifrar(chave, pacote, DONO, "cartoes"), falha("pacote_invalido"));   // trocado de documento
  const bytes = deBase64(pacote.ct); bytes[3] ^= 1;
  await assert.rejects(decifrar(chave, { ...pacote, ct: paraBase64(bytes) }, DONO, "dividas"), falha("pacote_invalido"));
  await assert.rejects(decifrar(chave, { ...pacote, v: 99 }, DONO, "dividas"), falha("pacote_invalido"));
  await assert.rejects(decifrar(chave, null, DONO, "dividas"), falha("pacote_invalido"));
});

test("trocar a senha mantém os dados e invalida a senha antiga", async () => {
  const { chave, chaves, codigoRecuperacao } = await criarCofre("antiga", DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  const { chaves: novas, chave: nova } = await trocarSenha(chaves, { senhaAtual: "antiga" }, "nova", DONO);
  assert.equal(nova.extractable, false);
  assert.deepEqual(await decifrar(await abrirComSenha(novas, "nova", DONO), pacote, DONO, "dividas"), DADOS);
  await assert.rejects(abrirComSenha(novas, "antiga", DONO), falha("senha_errada"));
  assert.deepEqual(await decifrar(await abrirComCodigo(novas, codigoRecuperacao, DONO), pacote, DONO, "dividas"), DADOS);
  await assert.rejects(trocarSenha(chaves, { senhaAtual: "chute" }, "nova", DONO), falha("senha_errada"));
});

test("esqueceu a senha: o código de recuperação permite criar uma senha nova", async () => {
  const { chave, chaves, codigoRecuperacao } = await criarCofre("esquecida", DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  const { chaves: novas } = await trocarSenha(chaves, { codigo: codigoRecuperacao }, "senha-nova", DONO);
  assert.deepEqual(await decifrar(await abrirComSenha(novas, "senha-nova", DONO), pacote, DONO, "dividas"), DADOS);
  await assert.rejects(trocarSenha(chaves, { codigo: "errado" }, "x", DONO), falha("codigo_errado"));
});

test("gerar um código de recuperação novo invalida o antigo", async () => {
  const { chave, chaves, codigoRecuperacao: antigo } = await criarCofre("s", DONO, RAPIDO);
  const pacote = await cifrar(chave, DADOS, DONO, "dividas");
  const { chaves: novas, codigoRecuperacao: novo } = await novoCodigoRecuperacao(chaves, "s", DONO);
  assert.notEqual(novo, antigo);
  assert.deepEqual(await decifrar(await abrirComCodigo(novas, novo, DONO), pacote, DONO, "dividas"), DADOS);
  await assert.rejects(abrirComCodigo(novas, antigo, DONO), falha("codigo_errado"));
  await assert.rejects(novoCodigoRecuperacao(chaves, "errada", DONO), falha("senha_errada"));
});

test("códigos de recuperação são sempre diferentes e bem formados", () => {
  const vistos = new Set(Array.from({ length: 200 }, gerarCodigoRecuperacao));
  assert.equal(vistos.size, 200);
  for (const c of vistos) assert.equal(limparCodigo(c).length, 24);
  assert.equal(limparCodigo("curto"), "");
  assert.equal(limparCodigo("OOOO-OOOO-OOOO-OOOO-OOOO-OOOO"), ""); // letra O não existe no alfabeto
});

test("base64 vai e volta, inclusive com muitos bytes", () => {
  const b = crypto.getRandomValues(new Uint8Array(50000));
  assert.deepEqual(deBase64(paraBase64(b)), b);
});

test("funciona com a proteção completa (600 mil rodadas) e aguenta um volume grande de dados", async () => {
  const { chave, chaves } = await criarCofre("senha-real", DONO);
  assert.equal(chaves.senha.iteracoes, ITERACOES);
  const grande = { tx: Array.from({ length: 5000 }, (_, i) => ({ id: i, desc: "Lançamento de teste", amount: i * 1.5, date: "2026-01-01" })) };
  const pacote = await cifrar(chave, grande, DONO, "lancamentos");
  assert.deepEqual(await decifrar(await abrirComSenha(chaves, "senha-real", DONO), pacote, DONO, "lancamentos"), grande);
});
