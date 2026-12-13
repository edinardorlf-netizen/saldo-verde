/* =====================================================================
   Saldo Verde · cifragem dos grupos compartilhados

   Cada grupo tem uma chave própria (AES-GCM de 256 bits), criada no aparelho de quem
   cria o grupo. Ela NUNCA vai para o servidor: viaja dentro do link de convite, depois
   do "#" (parte do endereço que o navegador não envia), e fica guardada no cofre
   pessoal de cada membro (cifrada com a chave da conta).

   Em cada documento do grupo, os campos sensíveis (nomes, valores, descrições, datas,
   quem pagou, divisão) são trocados por um pacote cifrado no campo "c". Ficam legíveis
   só os campos de estrutura que as regras do banco precisam: de qual grupo é, quem tem
   login, papel, quem criou e quando.

   Documentos sem "c" são de grupos antigos (anteriores à proteção) e passam direto.
   ===================================================================== */
import { cifrar, decifrar, paraBase64, deBase64 } from "./cofre.mjs";

/* Campos que vão para dentro do pacote cifrado, por coleção. */
export const SENSIVEIS = {
  groups: ["name", "emoji"],
  invites: ["name", "emoji", "nomes"],
  members: ["name", "share", "allowance"],
  expenses: ["description", "amount", "category", "date", "paid_by", "for_member", "split_mode", "status", "expense_splits"],
  settlements: ["from_member", "to_member", "amount", "date", "note"],
  recurring: ["description", "amount", "category", "day", "paid_by", "for_member", "split_mode", "split_weights", "start_month", "months", "end_month", "skipped", "status"],
};
/* Em "recurring" tudo é sensível, menos a estrutura. */
const CLAROS_RECURRING = ["id", "group_id", "created_by", "created_at", "c"];
const ehSensivel = (tabela, campo) => (tabela === "recurring" ? !CLAROS_RECURRING.includes(campo) : (SENSIVEIS[tabela] || []).includes(campo));

export const temSensivel = (tabela, objeto) => Object.keys(objeto || {}).some((k) => ehSensivel(tabela, k));
export const estaCifrado = (docu) => !!(docu && docu.c && docu.c.ct);

const b64url = (bytes) => paraBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64url = (txt) => deBase64(String(txt).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(txt).length + 3) % 4));
const subtle = () => globalThis.crypto.subtle;

/** Chave nova de grupo, como texto (43 caracteres) que cabe em um link. */
export function gerarChaveGrupo() {
  return b64url(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}
export const chaveValida = (txt) => typeof txt === "string" && /^[A-Za-z0-9_-]{43}$/.test(txt);

/** Texto da chave → chave pronta para uso. */
export async function importarChaveGrupo(txt) {
  if (!chaveValida(txt)) throw new Error("chave de grupo inválida");
  return subtle().importKey("raw", deB64url(txt), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** Separa os campos sensíveis e devolve o documento como vai para a nuvem: { ...claros, c }. */
export async function fechar(tabela, objeto, chave, gid) {
  const claros = {}, sens = {};
  for (const [k, v] of Object.entries(objeto)) (ehSensivel(tabela, k) ? sens : claros)[k] = v;
  delete claros.c;
  return { ...claros, c: await cifrar(chave, sens, gid, `grupo:${tabela}`) };
}

/** Documento da nuvem → documento legível. Sem "c" (grupo antigo) volta como veio.
    Lança erro se a chave não for a do grupo. */
export async function abrir(tabela, docu, chave, gid) {
  if (!estaCifrado(docu)) return docu;
  const { c, ...claros } = docu;
  return { ...claros, ...(await decifrar(chave, c, gid, `grupo:${tabela}`)) };
}

/* ---------- link de convite ---------- */
/** Link completo: o código vai na consulta e a chave depois do "#", que não é enviada ao servidor. */
export function montarLink(base, codigo, chaveTxt) {
  return `${base}?convite=${codigo}${chaveValida(chaveTxt) ? `#k=${chaveTxt}` : ""}`;
}

/** Lê o que a pessoa colou ou abriu: link completo, mensagem com o link ou só o código.
    Devolve { codigo, chave } (strings vazias quando não há). */
export function lerConvite(texto) {
  const t = String(texto || "").trim();
  const k = t.match(/[#&]k=([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/);
  const c = t.match(/[?&]convite=([A-Za-z0-9]{4,12})/i);
  const so = !c && /^[A-Za-z0-9]{4,12}$/.test(t) ? t : "";
  return { codigo: (c ? c[1] : so).toUpperCase(), chave: k ? k[1] : "" };
}
