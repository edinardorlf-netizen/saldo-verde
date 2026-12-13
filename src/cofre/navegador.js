/* =====================================================================
   Saldo Verde · cofre no navegador

   As três pontas que a sincronização (sincronia.mjs) precisa:
     - nuvemDoCofre(uid)  → lê e grava pacotes cifrados no Firestore
     - cacheDoCofre(uid)  → cópia cifrada no aparelho (abre sem internet)
     - guardarChave/lerChave → a chave de dados fica no navegador sem poder
       ser extraída, para não pedir a senha a cada abertura do app
   Nada aqui vê dado aberto, e nada escreve em log.
   ===================================================================== */
import { collection, doc, getDocsFromServer, getDocFromServer, setDoc, onSnapshot } from "firebase/firestore";
import { fb } from "../lib/nuvem.js";

const NOME_CHAVES = "chaves";
const cofre = (uid) => collection(fb.db, "usuarios", uid, "cofre");
const semRede = () => typeof navigator !== "undefined" && navigator.onLine === false;
const erroDeRede = () => Object.assign(new Error("Sem internet."), { rede: true });

/* ---------- chaves trancadas (senha e código de recuperação) ---------- */
export async function lerChaves(uid) {
  if (semRede()) throw erroDeRede();
  const s = await getDocFromServer(doc(cofre(uid), NOME_CHAVES));
  if (!s.exists()) return null;
  const { v, senha, recuperacao } = s.data();
  return { v, senha, recuperacao };
}
export async function gravarChaves(uid, chaves) {
  if (semRede()) throw erroDeRede();
  const { v, senha, recuperacao } = chaves;
  await setDoc(doc(cofre(uid), NOME_CHAVES), { v, senha, recuperacao, atualizado_em: new Date().toISOString() });
}

/* ---------- pacotes cifrados ---------- */
export function nuvemDoCofre(uid) {
  const pacote = (d) => { const { v, iv, ct, rev } = d.data(); return { nome: d.id, v, iv, ct, rev }; };
  return {
    async listar() {
      if (semRede()) throw erroDeRede();
      const s = await getDocsFromServer(cofre(uid));
      return s.docs.filter((d) => d.id !== NOME_CHAVES).map(pacote);
    },
    async ler(nome) {
      if (semRede()) throw erroDeRede();
      const s = await getDocFromServer(doc(cofre(uid), nome));
      return s.exists() ? pacote(s) : null;
    },
    async gravar(nome, d) {
      if (semRede()) throw erroDeRede();
      try { await setDoc(doc(cofre(uid), nome), d); }
      catch (e) {
        /* o banco recusa quando a revisão não é a seguinte: outro aparelho gravou antes */
        if (e && e.code === "permission-denied") throw Object.assign(new Error("conflito"), { conflito: true });
        throw e;
      }
    },
    ouvir(cb) {
      return onSnapshot(cofre(uid), (s) => {
        if (s.metadata.fromCache) return;
        const lista = s.docChanges()
          .filter((c) => c.type !== "removed" && c.doc.id !== NOME_CHAVES && !c.doc.metadata.hasPendingWrites)
          .map((c) => pacote(c.doc));
        if (lista.length) cb(lista);
      }, () => { /* sem permissão ou sem rede: a próxima sincronização resolve */ });
    },
  };
}

/* ---------- cópia cifrada no aparelho ---------- */
const chaveDoCache = (uid) => `saldo-verde-cofre-${uid}`;
export function cacheDoCofre(uid) {
  return {
    ler() { const t = localStorage.getItem(chaveDoCache(uid)); return t ? JSON.parse(t) : null; },
    gravar(o) { localStorage.setItem(chaveDoCache(uid), JSON.stringify(o)); },
    apagar() { localStorage.removeItem(chaveDoCache(uid)); },
  };
}

/* ---------- chave de dados guardada no navegador (IndexedDB, não extraível) ---------- */
const BANCO = "saldo-verde-cofre", LOJA = "chaves";
function abrirBanco() {
  return new Promise((ok, falha) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}
async function naLoja(modo, fn) {
  const banco = await abrirBanco();
  try {
    return await new Promise((ok, falha) => {
      const tx = banco.transaction(LOJA, modo);
      const pedido = fn(tx.objectStore(LOJA));
      tx.oncomplete = () => ok(pedido && pedido.result);
      tx.onerror = tx.onabort = () => falha(tx.error);
    });
  } finally { banco.close(); }
}
export async function guardarChave(uid, chave) { try { await naLoja("readwrite", (l) => l.put(chave, uid)); } catch (e) { /* sem IndexedDB: pede a senha na próxima abertura */ } }
export async function lerChave(uid) { try { return (await naLoja("readonly", (l) => l.get(uid))) || null; } catch (e) { return null; } }
export async function esquecerChaves() { try { await naLoja("readwrite", (l) => l.clear()); } catch (e) { /* ignora */ } }
