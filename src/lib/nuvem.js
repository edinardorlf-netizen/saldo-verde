/* =====================================================================
   Saldo Verde · nuvem dos grupos compartilhados (Firebase)

   Este arquivo imita a pequena parte da biblioteca do Supabase que o app usa
   (sb.auth, sb.from(...), sb.rpc(...), sb.channel(...)), mas guarda tudo no
   Firebase (Authentication + Firestore). Assim as telas não precisaram mudar.

   Coleções (todas no nível de cima, cada documento com group_id):
     groups        { name, kind, emoji, currency, invite_code, archived, created_by, created_at, memberUids[] }
     members       { group_id, user_id, name, role, is_child, share, allowance, created_at }
     memberships   id = <group_id>_<uid>  { group_id, user_id, member_id, role }  → quem tem login em cada grupo
     invites       id = código do convite  { group_id, name, kind, emoji, open[{id,name}] }
     expenses      { group_id, ..., expense_splits[{member_id, amount}] }
     settlements   { group_id, from_member, to_member, amount, date, note, created_by, created_at }
     recurring     { group_id, ..., skipped[] }
     feedback      sugestões (só gravação)
   As regras de segurança ficam em firebase/firestore.rules.
   ===================================================================== */
import { initializeApp } from "firebase/app";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile,
  sendPasswordResetEmail, updatePassword, signOut, connectAuthEmulator,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
} from "firebase/auth";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  setDoc,
  collection, doc, getDoc, getDocs, query, where, writeBatch, runTransaction, onSnapshot, arrayUnion, arrayRemove,
  connectFirestoreEmulator,
} from "firebase/firestore";
import { gerarChaveGrupo, chaveValida, importarChaveGrupo, fechar, abrir, estaCifrado, temSensivel, SENSIVEIS } from "../cofre/grupos.mjs";
import { getMessaging, getToken, deleteToken, isSupported as pushSuportado } from "firebase/messaging";

const cfg = (typeof window !== "undefined" && window.SALDO_VERDE_CONFIG && window.SALDO_VERDE_CONFIG.firebase) || null;

let auth = null, db = null, fbApp = null;
if (cfg && cfg.apiKey && cfg.projectId) {
  const app = initializeApp(cfg);
  fbApp = app;
  auth = getAuth(app);
  auth.languageCode = "pt";
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch (e) {
    db = initializeFirestore(app, {});
  }
  if (cfg.emulador) { // só para testes no computador (Firebase Emulator)
    connectAuthEmulator(auth, `http://${cfg.emulador}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, cfg.emulador, 8080);
  }
}

export const appUrl = () => (typeof location !== "undefined" ? `${location.origin}${location.pathname}` : "");

/* ---------- utilidades ---------- */
const agora = () => new Date().toISOString();
const novoId = (col) => doc(collection(db, col)).id;
const uidAtual = () => (auth && auth.currentUser ? auth.currentUser.uid : null);
const comId = (d) => ({ id: d.id, ...d.data() });
const ok = (data) => ({ data, error: null });
const falha = (e) => ({ data: null, error: traduz(e) });

/* Erros do Firebase viram as mesmas frases que o app já sabe mostrar (errMsg em groups.jsx). */
function traduz(e) {
  const code = (e && e.code) || "";
  const msg = (e && e.message) || String(e || "");
  const m = {
    "auth/invalid-credential": "Invalid login credentials",
    "auth/wrong-password": "Invalid login credentials",
    "auth/user-not-found": "Invalid login credentials",
    "auth/invalid-login-credentials": "Invalid login credentials",
    "auth/email-already-in-use": "User already registered",
    "auth/weak-password": "Password should be at least 6 characters",
    "auth/invalid-email": "invalid email",
    "auth/missing-email": "invalid email",
    "auth/network-request-failed": "Failed to fetch",
    "auth/too-many-requests": "too many requests",
    "auth/popup-closed-by-user": "login cancelado",
    "auth/cancelled-popup-request": "login cancelado",
    "auth/operation-not-allowed": "provedor desativado",
    "auth/unauthorized-domain": "dominio nao autorizado",
    "auth/account-exists-with-different-credential": "conta com outro metodo",
    "auth/requires-recent-login": "Por segurança, saia e entre de novo antes de trocar a senha.",
    "permission-denied": "permission denied",
    "unavailable": "Failed to fetch",
  }[code];
  return { message: m || msg, code };
}

/* ---------- login ---------- */
/* temSenha: a conta entra com e-mail e senha (e não só pelo Google) */
const sessao = (u) => (u ? { user: { id: u.uid, email: u.email, temSenha: (u.providerData || []).some((p) => p.providerId === "password"), user_metadata: { name: u.displayName || "" } } } : null);

const authApi = {
  async getSession() {
    if (!auth) return ok({ session: null });
    if (auth.authStateReady) await auth.authStateReady();
    return ok({ session: sessao(auth.currentUser) });
  },
  onAuthStateChange(cb) {
    const off = auth ? onAuthStateChanged(auth, (u) => cb(u ? "SIGNED_IN" : "SIGNED_OUT", sessao(u))) : () => {};
    return { data: { subscription: { unsubscribe: off } } };
  },
  async signInWithPassword({ email, password }) {
    try { const r = await signInWithEmailAndPassword(auth, email, password); return ok({ session: sessao(r.user) }); }
    catch (e) { return falha(e); }
  },
  async signUp({ email, password, options }) {
    try {
      const r = await createUserWithEmailAndPassword(auth, email, password);
      const name = options && options.data && options.data.name;
      if (name) await updateProfile(r.user, { displayName: name });
      return ok({ session: sessao(auth.currentUser) });
    } catch (e) { return falha(e); }
  },
  async resetPasswordForEmail(email) {
    try { await sendPasswordResetEmail(auth, email); return ok({}); }
    catch (e) { return e && e.code === "auth/user-not-found" ? ok({}) : falha(e); }
  },
  async updateUser({ password }) {
    try { await updatePassword(auth.currentUser, password); return ok({}); }
    catch (e) { return falha(e); }
  },
  /* Entrar com a conta Google. Abre uma janela; se o navegador bloquear, usa redirecionamento. */
  async signInWithGoogle() {
    const provedor = new GoogleAuthProvider();
    provedor.setCustomParameters({ prompt: "select_account" });
    try { const r = await signInWithPopup(auth, provedor); return ok({ session: sessao(r.user) }); }
    catch (e) {
      const c = (e && e.code) || "";
      if (c === "auth/popup-blocked" || c === "auth/operation-not-supported-in-this-environment") {
        try { await signInWithRedirect(auth, provedor); return ok({ session: null, redirecionando: true }); } catch (e2) { return falha(e2); }
      }
      return falha(e);
    }
  },
  /* Depois de voltar do redirecionamento do Google: devolve o erro, se houve. */
  async redirectResult() {
    try { await getRedirectResult(auth); return ok({}); } catch (e) { return falha(e); }
  },
  async signOut() { try { await signOut(auth); } catch (e) { /* ignora */ } return ok({}); },
};

/* ---------- chaves dos grupos (cifragem no aparelho) ----------
   As chaves vêm do cofre pessoal (App.jsx chama chavesGrupo.definir) e nunca vão para o servidor.
   Grupo sem chave aqui e com dados cifrados aparece como "trancado". Ver src/cofre/grupos.mjs. */
const textos = new Map();   // gid → chave em texto
const prontas = new Map();  // gid → CryptoKey
let aoGuardar = null;
export const chavesGrupo = {
  /* a lista do cofre é a verdade: chaves de outra conta ou de grupos que a pessoa deixou saem da memória */
  definir(lista) {
    const validas = (lista || []).filter((x) => x && chaveValida(x.k));
    const ids = new Set(validas.map((x) => x.id));
    for (const id of [...textos.keys()]) if (!ids.has(id)) { textos.delete(id); prontas.delete(id); }
    for (const x of validas) if (textos.get(x.id) !== x.k) { textos.set(x.id, x.k); prontas.delete(x.id); }
  },
  aoGuardar(fn) { aoGuardar = fn; },
  texto: (gid) => textos.get(gid) || "",
  tem: (gid) => textos.has(gid),
};
function guardarChave(gid, txt) {
  if (!chaveValida(txt) || textos.get(gid) === txt) return;
  textos.set(gid, txt); prontas.delete(gid);
  if (aoGuardar) aoGuardar(gid, txt);
}
/* saiu do grupo ou apagou: a chave sai do aparelho e do cofre */
function esquecerChave(gid) {
  if (!textos.has(gid)) return;
  textos.delete(gid); prontas.delete(gid);
  if (aoGuardar) aoGuardar(gid, null);
}
async function chaveDe(gid, txt) {
  const t = txt || textos.get(gid);
  if (!t) return null;
  if (txt) return importarChaveGrupo(txt);
  if (!prontas.has(gid)) prontas.set(gid, await importarChaveGrupo(t));
  return prontas.get(gid);
}
const gidDe = (tabela, d) => (tabela === "groups" ? d.id : d.group_id);
const TRANCADO = { name: "Grupo protegido", emoji: "🔒", locked: true };
/* Documento da nuvem → legível. Cifrado e sem chave (ou chave errada): grupo vira "trancado", o resto some da lista. */
async function abrirDoc(tabela, d) {
  if (!estaCifrado(d)) return d;
  try {
    const k = await chaveDe(gidDe(tabela, d));
    if (k) return await abrir(tabela, d, k, gidDe(tabela, d));
  } catch (e) { /* chave que não é deste grupo */ }
  if (tabela !== "groups") return null;
  const { c, ...resto } = d;
  return { ...resto, ...TRANCADO };
}
const abrirTodos = async (tabela, lista) => (await Promise.all(lista.map((d) => abrirDoc(tabela, d)))).filter(Boolean);
/* Como o documento vai para a nuvem: cifrado se o grupo tem chave; igual a antes nos grupos antigos. */
async function paraNuvem(tabela, gid, d) {
  const k = SENSIVEIS[tabela] ? await chaveDe(gid) : null;
  return k ? fechar(tabela, d, k, gid) : d;
}

/* ---------- leitura ---------- */
async function meusGrupos() {
  const uid = uidAtual();
  if (!uid) return [];
  const s = await getDocs(query(collection(db, "groups"), where("memberUids", "array-contains", uid)));
  return abrirTodos("groups", s.docs.map(comId));
}
async function doGrupo(col, gid) {
  const s = await getDocs(query(collection(db, col), where("group_id", "==", gid)));
  return abrirTodos(col, s.docs.map(comId));
}
async function deTodosMeusGrupos(col, grupos) {
  const gs = grupos || (await meusGrupos());
  const partes = await Promise.all(gs.map((g) => doGrupo(col, g.id)));
  return partes.flat();
}

/* Ordenação parecida com .order() do Supabase (aplicada no aparelho). */
function ordenar(lista, ordens) {
  if (!ordens.length) return lista;
  return [...lista].sort((a, b) => {
    for (const [campo, asc] of ordens) {
      const x = a[campo] ?? "", y = b[campo] ?? "";
      if (x < y) return asc ? -1 : 1;
      if (x > y) return asc ? 1 : -1;
    }
    return 0;
  });
}

/* Busca usada por .select(): só os filtros que o app usa (eq em id ou group_id). */
async function buscar(tabela, filtros, select) {
  const fId = filtros.find((f) => f[0] === "id");
  const fG = filtros.find((f) => f[0] === "group_id");
  if (tabela === "groups") {
    if (fId) {
      const s = await getDoc(doc(db, "groups", fId[1]));
      return s.exists() ? abrirTodos("groups", [comId(s)]) : [];
    }
    const gs = await meusGrupos();
    if (/members\(/.test(select || "")) {
      const ms = await Promise.all(gs.map((g) => doGrupo("members", g.id)));
      gs.forEach((g, i) => { g.members = ordenar(ms[i], [["created_at", true]]); });
    }
    return gs;
  }
  if (fId) {
    const s = await getDoc(doc(db, tabela, fId[1]));
    return s.exists() ? abrirTodos(tabela, [comId(s)]) : [];
  }
  return fG ? doGrupo(tabela, fG[1]) : deTodosMeusGrupos(tabela);
}

/* ---------- escrita ---------- */
const LIMPA = { groups: ["name", "archived"], members: ["name", "share", "is_child", "allowance", "role"] };

/* Lista de nomes sem login (para quem entra pelo convite escolher quem é). Fica no documento do convite. */
async function atualizarConvite(gid, batch) {
  const g = await getDoc(doc(db, "groups", gid));
  if (!g.exists()) return;
  const ms = ordenar(await doGrupo("members", gid), [["created_at", true]]);
  const livres = ms.filter((m) => !m.user_id && !m.is_child);
  const ref = doc(db, "invites", g.data().invite_code);
  const k = await chaveDe(gid);
  let patch = { open: livres.map((m) => ({ id: m.id, name: m.name })) };
  if (k) { // grupo protegido: os nomes vão cifrados; em claro ficam só os ids
    const gr = await abrir("groups", comId(g), k, gid);
    const f = await fechar("invites", { name: gr.name, emoji: gr.emoji, nomes: Object.fromEntries(livres.map((m) => [m.id, m.name])) }, k, gid);
    patch = { open: livres.map((m) => ({ id: m.id })), c: f.c };
  }
  if (batch) batch.update(ref, patch); else { const b = writeBatch(db); b.update(ref, patch); await b.commit(); }
}

async function inserir(tabela, linhas) {
  const uid = uidAtual();
  const b = writeBatch(db);
  const criadas = [];
  for (const l of linhas) {
    const id = novoId(tabela);
    let d = { ...l, created_at: agora() };
    if (tabela === "members") d = { user_id: null, role: "membro", is_child: false, share: 1, allowance: null, ...d };
    if (tabela === "settlements") d = { note: null, created_by: uid, ...d };
    if (tabela === "recurring") d = { for_member: null, split_weights: {}, months: null, end_month: null, skipped: [], created_by: uid, ...d };
    if (tabela === "feedback") d = { ...d, user_id: uid || null };
    b.set(doc(db, tabela, id), await paraNuvem(tabela, d.group_id, d));
    criadas.push({ id, ...d });
  }
  await b.commit();
  if (tabela === "members") await atualizarConvite(linhas[0].group_id);
  return criadas;
}

async function atualizar(tabela, id, patch) {
  const ref = doc(db, tabela, id);
  if (tabela === "members") {
    const atual = await getDoc(ref);
    if (!atual.exists()) throw { message: "Pessoa não encontrada" };
    const m = atual.data();
    const b = writeBatch(db);
    b.update(ref, await patchParaNuvem(tabela, m.group_id, comId(atual), patch));
    if (m.user_id && patch.role && patch.role !== m.role) {
      b.update(doc(db, "memberships", `${m.group_id}_${m.user_id}`), { role: patch.role });
    }
    await b.commit();
    await atualizarConvite(m.group_id);
    return;
  }
  const b = writeBatch(db);
  let cifrado = false;
  if (SENSIVEIS[tabela] && temSensivel(tabela, patch)) {
    const s = await getDoc(ref);
    if (s.exists() && estaCifrado(s.data())) { cifrado = true; b.update(ref, await patchParaNuvem(tabela, gidDe(tabela, comId(s)), comId(s), patch)); }
  }
  if (!cifrado) b.update(ref, patch);
  if (tabela === "groups" && patch.name && !cifrado) {
    const g = await getDoc(ref);
    if (g.exists()) b.update(doc(db, "invites", g.data().invite_code), { name: patch.name });
  }
  await b.commit();
  if (tabela === "groups" && patch.name && cifrado) await atualizarConvite(id);
}

/* Alteração parcial de um documento cifrado: abre, aplica a mudança e fecha de novo.
   Devolve o que mandar para a nuvem (campos legíveis alterados + pacote novo). Grupo antigo: a própria alteração. */
async function patchParaNuvem(tabela, gid, atual, patch) {
  if (!estaCifrado(atual) || !temSensivel(tabela, patch)) return patch;
  const k = await chaveDe(gid);
  if (!k) throw { message: "grupo trancado" };
  const { id, ...aberto } = await abrir(tabela, atual, k, gid);
  const f = await fechar(tabela, { ...aberto, ...patch }, k, gid);
  const saida = { c: f.c };
  for (const campo of Object.keys(patch)) if (campo in f) saida[campo] = f[campo];
  return saida;
}

async function apagar(tabela, id) {
  const ref = doc(db, tabela, id);
  if (tabela === "members") {
    const s = await getDoc(ref);
    if (!s.exists()) return;
    const m = s.data();
    const [ex, st] = await Promise.all([doGrupo("expenses", m.group_id), doGrupo("settlements", m.group_id)]);
    const usado = ex.some((e) => e.paid_by === id || e.for_member === id || (e.expense_splits || []).some((x) => x.member_id === id))
      || st.some((x) => x.from_member === id || x.to_member === id);
    if (usado) throw { message: "foreign key" };
    const b = writeBatch(db);
    b.delete(ref);
    if (m.user_id) { // tinha login: tira o acesso dele ao grupo também
      b.delete(doc(db, "memberships", `${m.group_id}_${m.user_id}`));
      b.update(doc(db, "groups", m.group_id), { memberUids: arrayRemove(m.user_id) });
    }
    await b.commit();
    await atualizarConvite(m.group_id);
    return;
  }
  if (tabela === "groups") {
    const g = await getDoc(ref);
    if (!g.exists()) return;
    // Apaga tudo do grupo; o grupo e o convite por último. (Lista crua: apaga mesmo sem a chave do grupo.)
    const cru = async (c) => (await getDocs(query(collection(db, c), where("group_id", "==", id)))).docs.map(comId);
    const filhos = await Promise.all(["expenses", "settlements", "recurring"].map(cru));
    const refs = [];
    ["expenses", "settlements", "recurring"].forEach((c, i) => filhos[i].forEach((x) => refs.push(doc(db, c, x.id))));
    for (let i = 0; i < refs.length; i += 400) {
      const b = writeBatch(db); refs.slice(i, i + 400).forEach((r) => b.delete(r)); await b.commit();
    }
    const ms = await cru("members");
    /* as regras não deixam o admin apagar o próprio cadastro enquanto ele tem login;
       primeiro ele libera o nome (como em "sair do grupo"), depois apaga tudo */
    const meu = ms.find((m) => m.user_id === uidAtual());
    if (meu) { const b0 = writeBatch(db); b0.update(doc(db, "members", meu.id), { user_id: null, role: "membro" }); await b0.commit(); }
    const b = writeBatch(db);
    ms.forEach((m) => b.delete(doc(db, "members", m.id)));
    b.delete(doc(db, "invites", g.data().invite_code));
    await b.commit();
    const ships = await doGrupo("memberships", id);
    const uid = uidAtual();
    const b2 = writeBatch(db);
    ships.filter((s) => s.user_id !== uid).forEach((s) => b2.delete(doc(db, "memberships", s.id)));
    b2.delete(ref);
    b2.delete(doc(db, "memberships", `${id}_${uid}`));
    await b2.commit();
    esquecerChave(id);
    return;
  }
  const b = writeBatch(db);
  b.delete(ref);
  await b.commit();
}

/* Construtor de consulta no estilo sb.from("tabela")... */
function from(tabela) {
  const st = { op: "select", select: "*", filtros: [], ordens: [], valores: null, single: false, maybe: false };
  const run = async () => {
    try {
      if (!db) throw { message: "nuvem não configurada" };
      if (st.op === "select") {
        const linhas = ordenar(await buscar(tabela, st.filtros, st.select), st.ordens);
        if (st.single || st.maybe) return ok(linhas[0] || null);
        return ok(linhas);
      }
      if (st.op === "insert") {
        const criadas = await inserir(tabela, Array.isArray(st.valores) ? st.valores : [st.valores]);
        return ok(st.single || st.maybe ? criadas[0] : criadas);
      }
      const fId = st.filtros.find((f) => f[0] === "id");
      if (!fId) throw { message: "filtro por id obrigatório" };
      if (st.op === "update") await atualizar(tabela, fId[1], st.valores);
      if (st.op === "delete") await apagar(tabela, fId[1]);
      return ok(null);
    } catch (e) { return falha(e); }
  };
  const q = {
    select(s) { if (st.op === "select") st.select = s || "*"; return q; },
    insert(v) { st.op = "insert"; st.valores = v; return q; },
    update(v) { st.op = "update"; st.valores = v; return q; },
    delete() { st.op = "delete"; return q; },
    eq(c, v) { st.filtros.push([c, v]); return q; },
    order(c, o) { st.ordens.push([c, !o || o.ascending !== false]); return q; },
    single() { st.single = true; return q; },
    maybeSingle() { st.maybe = true; return q; },
    then(res, rej) { return run().then(res, rej); },
  };
  return q;
}

/* ---------- funções (antes eram funções do banco no Supabase) ---------- */
const LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codigo = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => LETRAS[n % LETRAS.length]).join("");

const rpcs = {
  async create_group({ p_name, p_kind, p_emoji, p_currency, p_my_name, p_others }) {
    const uid = uidAtual();
    if (!uid) throw { message: "Faça login para criar um grupo" };
    let code = codigo();
    for (let i = 0; i < 5 && (await getDoc(doc(db, "invites", code))).exists(); i++) code = codigo();
    const gid = novoId("groups");
    const meuId = novoId("members");
    const t = agora();
    const nome = String(p_name || "").trim().slice(0, 60);
    const emoji = p_emoji || "🏠";
    const outros = (p_others || []).filter((o) => String(o.name || "").trim()).map((o, i) => ({
      id: novoId("members"), group_id: gid, user_id: null, name: String(o.name).trim().slice(0, 40), role: "membro",
      is_child: !!o.is_child, share: 1, allowance: null, created_at: new Date(Date.now() + i + 1).toISOString(),
    }));
    /* todo grupo novo nasce protegido: a chave é criada aqui e só sai do aparelho dentro do link de convite */
    const chaveTxt = gerarChaveGrupo();
    const k = await importarChaveGrupo(chaveTxt);
    const livres = outros.filter((o) => !o.is_child);
    const b = writeBatch(db);
    b.set(doc(db, "groups", gid), await fechar("groups", { name: nome, kind: p_kind, emoji, currency: p_currency || "BRL", invite_code: code, archived: false, created_by: uid, created_at: t, memberUids: [uid] }, k, gid));
    b.set(doc(db, "memberships", `${gid}_${uid}`), { group_id: gid, user_id: uid, member_id: meuId, role: "admin" });
    b.set(doc(db, "members", meuId), await fechar("members", { group_id: gid, user_id: uid, name: String(p_my_name || "Eu").trim().slice(0, 40) || "Eu", role: "admin", is_child: false, share: 1, allowance: null, created_at: t }, k, gid));
    for (const { id, ...m } of outros) b.set(doc(db, "members", id), await fechar("members", m, k, gid));
    const conv = await fechar("invites", { name: nome, emoji, nomes: Object.fromEntries(livres.map((o) => [o.id, o.name])) }, k, gid);
    b.set(doc(db, "invites", code), { group_id: gid, kind: p_kind, open: livres.map((o) => ({ id: o.id })), c: conv.c });
    await b.commit();
    guardarChave(gid, chaveTxt);
    return gid;
  },

  async group_preview({ p_code, p_key }) {
    const code = String(p_code || "").trim().toUpperCase();
    const s = await getDoc(doc(db, "invites", code));
    if (!s.exists()) return null;
    let inv = s.data();
    const gid = inv.group_id;
    const ja = (await getDoc(doc(db, "memberships", `${gid}_${uidAtual()}`))).exists();
    if (estaCifrado(inv)) {
      const txt = chaveValida(p_key) ? p_key : chavesGrupo.texto(gid);
      if (!txt) throw { message: "convite sem chave" };
      try { inv = await abrir("invites", inv, await chaveDe(gid, txt), gid); } catch (e) { throw { message: "convite com chave errada" }; }
      if (ja) guardarChave(gid, txt); // já é do grupo e abriu o link de novo: recupera o acesso neste cofre
      return { id: gid, name: inv.name, kind: inv.kind, emoji: inv.emoji, already: ja, open: (inv.open || []).map((o) => ({ id: o.id, name: (inv.nomes || {})[o.id] || "Sem nome" })) };
    }
    return { id: gid, name: inv.name, kind: inv.kind, emoji: inv.emoji, already: ja, open: inv.open || [] };
  },

  async join_group({ p_code, p_name, p_claim, p_key }) {
    const uid = uidAtual();
    if (!uid) throw { message: "Faça login para entrar no grupo" };
    const code = String(p_code || "").trim().toUpperCase();
    const inv = await getDoc(doc(db, "invites", code));
    if (!inv.exists()) throw { message: "Código de convite não encontrado" };
    const gid = inv.data().group_id;
    const protegido = estaCifrado(inv.data());
    const txt = chaveValida(p_key) ? p_key : chavesGrupo.texto(gid);
    let k = null;
    if (protegido) {
      if (!txt) throw { message: "convite sem chave" };
      k = await chaveDe(gid, txt);
      try { await abrir("invites", inv.data(), k, gid); } catch (e) { throw { message: "convite com chave errada" }; }
    }
    const shipRef = doc(db, "memberships", `${gid}_${uid}`);
    if ((await getDoc(shipRef)).exists()) { if (k) guardarChave(gid, txt); return gid; }
    const open = inv.data().open || [];
    const b = writeBatch(db);
    let mid;
    if (p_claim && open.some((o) => o.id === p_claim)) {
      mid = p_claim;
      b.update(doc(db, "members", mid), { user_id: uid, join_code: code });
    } else {
      mid = novoId("members");
      const novo = { group_id: gid, user_id: uid, name: String(p_name || "").trim().slice(0, 40) || "Membro", role: "membro", is_child: false, share: 1, allowance: null, created_at: agora(), join_code: code };
      b.set(doc(db, "members", mid), k ? await fechar("members", novo, k, gid) : novo);
    }
    b.set(shipRef, { group_id: gid, user_id: uid, member_id: mid, role: "membro" });
    b.update(doc(db, "groups", gid), { memberUids: arrayUnion(uid) });
    b.update(doc(db, "invites", code), { open: open.filter((o) => o.id !== mid) });
    await b.commit();
    if (k) guardarChave(gid, txt);
    return gid;
  },

  async leave_group({ p_group }) {
    const uid = uidAtual();
    const gid = p_group;
    const shipRef = doc(db, "memberships", `${gid}_${uid}`);
    const ship = await getDoc(shipRef);
    if (!ship.exists()) return null;
    const { member_id, role } = ship.data();
    const b = writeBatch(db);
    if (role === "admin") {
      const outros = (await doGrupo("memberships", gid)).filter((s) => s.user_id !== uid);
      if (outros.length && !outros.some((s) => s.role === "admin")) {
        const novo = outros.sort((x, y) => String(x.id).localeCompare(String(y.id)))[0];
        b.update(doc(db, "memberships", novo.id), { role: "admin" });
        b.update(doc(db, "members", novo.member_id), { role: "admin" });
      }
    }
    // O nome fica no grupo, sem login, e volta para a lista do convite (outra pessoa pode assumir).
    const g = await getDoc(doc(db, "groups", gid));
    const euDoc = await getDoc(doc(db, "members", member_id));
    const eu = { exists: () => euDoc.exists(), data: () => euDoc.data() };
    if (g.exists() && eu.exists()) {
      const invRef = doc(db, "invites", g.data().invite_code);
      const inv = await getDoc(invRef);
      const open = (inv.exists() && inv.data().open) || [];
      if (!eu.data().is_child && !open.some((o) => o.id === member_id)) {
        const k = inv.exists() && estaCifrado(inv.data()) ? await chaveDe(gid) : null;
        if (k) { // grupo protegido: o nome volta para a lista do convite, cifrado
          const aberto = await abrir("invites", inv.data(), k, gid);
          const meu = await abrir("members", comId(euDoc), k, gid);
          const f = await fechar("invites", { name: aberto.name, emoji: aberto.emoji, nomes: { ...(aberto.nomes || {}), [member_id]: meu.name } }, k, gid);
          b.update(invRef, { open: [...open, { id: member_id }], c: f.c });
        } else if (!inv.exists() || !estaCifrado(inv.data())) {
          b.update(invRef, { open: [...open, { id: member_id, name: eu.data().name }] });
        }
      }
    }
    b.update(doc(db, "members", member_id), { user_id: null, role: "membro" });
    b.update(doc(db, "groups", gid), { memberUids: arrayRemove(uid) });
    b.delete(shipRef);
    await b.commit();
    esquecerChave(gid);
    return null;
  },

  async save_expense(p) {
    const uid = uidAtual();
    const splits = (p.p_splits || []).filter((s) => Number(s.amount) > 0).map((s) => ({ member_id: s.member_id, amount: Math.round(Number(s.amount) * 100) / 100 }));
    if (!splits.length) throw { message: "Escolha pelo menos uma pessoa na divisão" };
    const total = splits.reduce((a, s) => a + s.amount, 0);
    if (Math.abs(total - Number(p.p_amount)) > 0.01) throw { message: "A soma da divisão é diferente do valor da despesa" };
    const dados = {
      group_id: p.p_group, description: String(p.p_description || "").trim().slice(0, 80), amount: Number(p.p_amount), category: p.p_category,
      date: p.p_date, paid_by: p.p_paid_by, for_member: p.p_for || null, split_mode: p.p_mode, status: p.p_status || "pago", expense_splits: splits,
    };
    if (p.p_id) {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "expenses", p.p_id);
        const s = await tx.get(ref);
        if (!s.exists()) throw { message: "Despesa não encontrada" };
        tx.update(ref, estaCifrado(s.data()) ? await patchParaNuvem("expenses", p.p_group, comId(s), dados) : dados);
      });
      return p.p_id;
    }
    const occ = p.p_recurring ? `${String(p.p_occurrence).slice(0, 7)}-01` : null;
    // Parcela de conta fixa: um documento por mês (id fixo), para duas pessoas não pagarem a mesma conta.
    const id = p.p_recurring ? `${p.p_recurring}_${occ.slice(0, 7)}` : novoId("expenses");
    await runTransaction(db, async (tx) => {
      const ref = doc(db, "expenses", id);
      if (p.p_recurring && (await tx.get(ref)).exists()) throw { message: "duplicate key" };
      tx.set(ref, await paraNuvem("expenses", p.p_group, { ...dados, recurring_id: p.p_recurring || null, occurrence: occ, created_by: uid, created_at: agora() }));
    });
    return id;
  },
};

async function rpc(nome, args) {
  try {
    if (!db) throw { message: "nuvem não configurada" };
    return ok(await rpcs[nome](args || {}));
  } catch (e) { return falha(e); }
}

/* ---------- tempo real: avisa quando algo do grupo muda ---------- */
function channel() {
  const ouvintes = [];
  let offs = [];
  const ch = {
    on(_tipo, { table, filter }, cb) { ouvintes.push({ table, filter, cb }); return ch; },
    subscribe() {
      offs = ouvintes.map(({ table, filter, cb }) => {
        const [campo, valor] = String(filter || "").split("=eq.");
        let primeiro = true;
        const avisa = () => { if (primeiro) { primeiro = false; return; } cb(); };
        const erro = () => { /* sem permissão (ex.: saiu do grupo): ignora */ };
        if (campo === "id") return onSnapshot(doc(db, table, valor), avisa, erro);
        return onSnapshot(query(collection(db, table), where(campo, "==", valor)), avisa, erro);
      });
      return ch;
    },
    _off() { offs.forEach((f) => f()); offs = []; },
  };
  return ch;
}

/* Acesso direto ao Firebase para o cofre dos dados pessoais (src/cofre/navegador.js). */
export const fb = { auth, db };

export const sb = auth && db
  ? { auth: authApi, from, rpc, channel, removeChannel: (ch) => ch && ch._off && ch._off() }
  : null;

/* ---------- Avisos no celular (push) dos lembretes de negociação ----------
   Documento avisos/{uid}: { tokens: [aparelhos], datas: ["AAAA-MM-DD"], atualizado_em }.
   É o único dado pessoal legível na nuvem: só datas, sem credor, valor ou texto.
   O envio é feito uma vez por dia por scripts/enviar-lembretes.mjs. */
const VAPID = (typeof window !== "undefined" && window.SALDO_VERDE_CONFIG && window.SALDO_VERDE_CONFIG.vapidKey) || "";
const docAvisos = () => doc(db, "avisos", auth.currentUser.uid);
export const avisos = {
  configurado: () => !!(VAPID && fbApp),
  async suportado() {
    try { return !!VAPID && typeof Notification !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && (await pushSuportado()); } catch (e) { return false; }
  },
  permissao: () => (typeof Notification !== "undefined" ? Notification.permission : "denied"),
  /* pede a permissão, registra este aparelho e grava as datas. Devolve { token } ou { erro }. */
  async ativar(datas) {
    try {
      const p = await Notification.requestPermission();
      if (p !== "granted") return { erro: "negado" };
      const reg = await navigator.serviceWorker.ready;
      const token = await getToken(getMessaging(fbApp), { vapidKey: VAPID, serviceWorkerRegistration: reg });
      if (!token) return { erro: "sem_token" };
      await setDoc(docAvisos(), { tokens: arrayUnion(token), datas: datas || [], atualizado_em: agora() }, { merge: true });
      return { token };
    } catch (e) { return { erro: "falhou" }; }
  },
  async gravarDatas(datas) {
    try { await setDoc(docAvisos(), { datas: datas || [], atualizado_em: agora() }, { merge: true }); return true; } catch (e) { return false; }
  },
  async desativar(token) {
    try { await setDoc(docAvisos(), { tokens: arrayRemove(token), atualizado_em: agora() }, { merge: true }); } catch (e) { /* segue */ }
    try { await deleteToken(getMessaging(fbApp)); } catch (e) { /* segue */ }
  },
};
