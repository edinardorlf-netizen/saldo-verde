/* =====================================================================
   Saldo Verde · cofre (criptografia no aparelho)

   Os dados financeiros são embaralhados aqui, no aparelho, antes de irem
   para a nuvem. O banco só guarda texto cifrado: nem quem administra o
   projeto consegue ler, e um vazamento do banco não expõe nada.

   Como funciona:
   - Cada conta tem uma CHAVE DE DADOS aleatória (AES-GCM de 256 bits).
   - Essa chave nunca sobe aberta. Sobem duas cópias trancadas:
       1. trancada com a senha da conta          (PBKDF2-SHA256 → AES-GCM)
       2. trancada com o código de recuperação   (idem)
   - Esqueceu a senha? O código de recuperação abre a 2ª cópia.
     Perdeu os dois? Ninguém recupera os dados, nem nós. É o preço de
     ninguém mais conseguir ler.
   - Cada pacote cifrado é amarrado ao dono e ao nome do documento
     (dado autenticado), então não dá para trocar pacotes de lugar.

   Só usa a criptografia do próprio navegador (WebCrypto). Funções sem
   tela e sem rede. Nada daqui escreve em log.
   ===================================================================== */

export const VERSAO = 1;
export const ITERACOES = 600000; /* PBKDF2-SHA256, recomendação atual da OWASP */
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; /* 32 símbolos, sem I, O, 0 e 1 */
const TAM_CODIGO = 24; /* 24 × 5 bits = 120 bits */

const subtle = () => {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new ErroCofre("sem_cripto", "Este navegador não permite proteger os dados. Atualize o navegador.");
  return c.subtle;
};
const aleatorio = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const utf8 = (s) => new TextEncoder().encode(s);

export class ErroCofre extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.name = "ErroCofre"; this.codigo = codigo; }
}

export function paraBase64(bytes) {
  let s = "";
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function deBase64(texto) {
  const s = atob(texto);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

/* ---------- Código de recuperação ---------- */
export function gerarCodigoRecuperacao() {
  const letras = Array.from(aleatorio(TAM_CODIGO), (n) => ALFABETO[n % 32]).join(""); /* 256 % 32 = 0: sem viés */
  return letras.match(/.{4}/g).join("-");
}
/** Aceita o código digitado com espaços, traços ou minúsculas. Inválido → "". */
export function limparCodigo(digitado) {
  const s = String(digitado || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === TAM_CODIGO && [...s].every((c) => ALFABETO.includes(c)) ? s : "";
}

/* ---------- Chaves ---------- */
async function chaveDoSegredo(segredo, sal, iteracoes) {
  const base = await subtle().importKey("raw", utf8(segredo.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteracoes }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const rotulo = (dono, nome) => utf8(`saldo-verde|v${VERSAO}|${dono}|${nome}`);

async function trancar(chaveBruta, segredo, dono, nome, iteracoes) {
  const sal = aleatorio(16), iv = aleatorio(12);
  const kek = await chaveDoSegredo(segredo, sal, iteracoes);
  const ct = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: rotulo(dono, `chave:${nome}`) }, kek, chaveBruta);
  return { sal: paraBase64(sal), iv: paraBase64(iv), ct: paraBase64(ct), iteracoes };
}

async function destrancar(copia, segredo, dono, nome, extraivel) {
  if (!copia || !copia.sal || !copia.iv || !copia.ct || !(copia.iteracoes >= 1)) throw new ErroCofre("cofre_invalido", "Os dados de proteção desta conta estão incompletos.");
  const kek = await chaveDoSegredo(segredo, deBase64(copia.sal), copia.iteracoes);
  let bruta;
  try {
    bruta = await subtle().decrypt({ name: "AES-GCM", iv: deBase64(copia.iv), additionalData: rotulo(dono, `chave:${nome}`) }, kek, deBase64(copia.ct));
  } catch (e) {
    throw new ErroCofre(nome === "senha" ? "senha_errada" : "codigo_errado", nome === "senha" ? "Senha incorreta." : "Código de recuperação incorreto.");
  }
  return importarChave(new Uint8Array(bruta), extraivel);
}

const importarChave = (bruta, extraivel) => subtle().importKey("raw", bruta, { name: "AES-GCM" }, !!extraivel, ["encrypt", "decrypt"]);

/** Cria o cofre de uma conta nova.
    Devolve: chaves (o que vai para a nuvem), chave (para usar agora) e o código de recuperação (mostrar UMA vez). */
export async function criarCofre(senha, dono, { iteracoes = ITERACOES } = {}) {
  exigir(senha, dono);
  const bruta = aleatorio(32);
  const codigo = gerarCodigoRecuperacao();
  const chaves = {
    v: VERSAO,
    senha: await trancar(bruta, senha, dono, "senha", iteracoes),
    recuperacao: await trancar(bruta, limparCodigo(codigo), dono, "recuperacao", iteracoes),
  };
  const chave = await importarChave(bruta, false);
  bruta.fill(0);
  return { chaves, chave, codigoRecuperacao: codigo };
}

/** Abre o cofre com a senha da conta. A chave devolvida não pode ser extraída do navegador. */
export async function abrirComSenha(chaves, senha, dono) {
  exigir(senha, dono); conferirVersao(chaves);
  return destrancar(chaves.senha, senha, dono, "senha", false);
}

/** Abre o cofre com o código de recuperação (quando a senha foi esquecida ou redefinida por e-mail). */
export async function abrirComCodigo(chaves, codigo, dono) {
  conferirVersao(chaves);
  const limpo = limparCodigo(codigo);
  if (!limpo) throw new ErroCofre("codigo_errado", "Código de recuperação incorreto.");
  return destrancar(chaves.recuperacao, limpo, dono, "recuperacao", false);
}

/** Troca a senha: destranca com a senha atual OU com o código e tranca de novo com a senha nova.
    Os dados não precisam ser cifrados de novo. O código de recuperação continua o mesmo. */
export async function trocarSenha(chaves, { senhaAtual, codigo }, novaSenha, dono) {
  exigir(novaSenha, dono); conferirVersao(chaves);
  const aberta = senhaAtual != null
    ? await destrancar(chaves.senha, senhaAtual, dono, "senha", true)
    : await destrancar(chaves.recuperacao, limparCodigo(codigo) || "-", dono, "recuperacao", true);
  const bruta = new Uint8Array(await subtle().exportKey("raw", aberta));
  const novas = { ...chaves, senha: await trancar(bruta, novaSenha, dono, "senha", chaves.senha.iteracoes || ITERACOES) };
  const chave = await importarChave(bruta, false);
  bruta.fill(0);
  return { chaves: novas, chave };
}

/** Gera um código de recuperação novo (o antigo deixa de valer). Precisa da senha. */
export async function novoCodigoRecuperacao(chaves, senha, dono) {
  conferirVersao(chaves);
  const aberta = await destrancar(chaves.senha, senha, dono, "senha", true);
  const bruta = new Uint8Array(await subtle().exportKey("raw", aberta));
  const codigo = gerarCodigoRecuperacao();
  const novas = { ...chaves, recuperacao: await trancar(bruta, limparCodigo(codigo), dono, "recuperacao", chaves.recuperacao.iteracoes || ITERACOES) };
  bruta.fill(0);
  return { chaves: novas, codigoRecuperacao: codigo };
}

/* ---------- Dados ---------- */
/** Cifra um objeto. `nome` identifica o documento (ex.: "dividas"); o pacote só abre para o mesmo dono e nome. */
export async function cifrar(chave, objeto, dono, nome) {
  exigir("x", dono);
  const iv = aleatorio(12);
  const ct = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: rotulo(dono, `dados:${nome}`) }, chave, utf8(JSON.stringify(objeto)));
  return { v: VERSAO, iv: paraBase64(iv), ct: paraBase64(ct) };
}

export async function decifrar(chave, pacote, dono, nome) {
  if (!pacote || pacote.v !== VERSAO || !pacote.iv || !pacote.ct) throw new ErroCofre("pacote_invalido", "Não foi possível ler estes dados.");
  let claro;
  try {
    claro = await subtle().decrypt({ name: "AES-GCM", iv: deBase64(pacote.iv), additionalData: rotulo(dono, `dados:${nome}`) }, chave, deBase64(pacote.ct));
  } catch (e) {
    throw new ErroCofre("pacote_invalido", "Não foi possível ler estes dados. Eles podem ter sido alterados ou pertencem a outra conta.");
  }
  return JSON.parse(new TextDecoder().decode(claro));
}

function exigir(senha, dono) {
  if (typeof senha !== "string" || senha.length === 0) throw new ErroCofre("senha_vazia", "Informe a senha.");
  if (typeof dono !== "string" || dono.length === 0) throw new ErroCofre("sem_dono", "Entre na conta primeiro.");
}
function conferirVersao(chaves) {
  if (!chaves || chaves.v !== VERSAO) throw new ErroCofre("cofre_invalido", "Os dados de proteção desta conta não foram reconhecidos. Atualize o app.");
}
