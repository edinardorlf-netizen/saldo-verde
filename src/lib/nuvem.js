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

/* ---------- leitura ---------- */
async function meusGrupos() {
  const uid = uidAtual();
  if (!uid) return [];
  const s = await getDocs(query(collection(db, "groups"), where("memberUids", "array-contains", uid)));
  return s.docs.map(comId);
}
async function doGrupo(col, gid) {
  const s = await getDocs(query(collection(db, col), where("group_id", "==", gid)));
  return s.docs.map(comId);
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
      return s.exists() ? [comId(s)] : [];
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
    return s.exists() ? [comId(s)] : [];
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
  const open = ms.filter((m) => !m.user_id && !m.is_child).map((m) => ({ id: m.id, name: m.name }));
  const ref = doc(db, "invites", g.data().invite_code);
  if (batch) batch.update(ref, { open }); else { const b = writeBatch(db); b.update(ref, { open }); await b.commit(); }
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
    b.set(doc(db, tabela, id), d);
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
    b.update(ref, patch);
    if (m.user_id && patch.role && patch.role !== m.role) {
      b.update(doc(db, "memberships", `${m.group_id}_${m.user_id}`), { role: patch.role });
    }
    await b.commit();
    await atualizarConvite(m.group_id);
    return;
  }
  const b = writeBatch(db);
  b.update(ref, patch);
  if (tabela === "groups" && patch.name) {
    const g = await getDoc(ref);
    if (g.exists()) b.update(doc(db, "invites", g.data().invite_code), { name: patch.name });
  }
  await b.commit();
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
    // Apaga tudo do grupo; o grupo e o convite por último.
    const filhos = await Promise.all(["expenses", "settlements", "recurring"].map((c) => doGrupo(c, id)));
    const refs = [];
    ["expenses", "settlements", "recurring"].forEach((c, i) => filhos[i].forEach((x) => refs.push(doc(db, c, x.id))));
    for (let i = 0; i < refs.length; i += 400) {
      const b = writeBatch(db); refs.slice(i, i + 400).forEach((r) => b.delete(r)); await b.commit();
    }
    const ms = await doGrupo("members", id);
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
    const b = writeBatch(db);
    b.set(doc(db, "groups", gid), { name: nome, kind: p_kind, emoji, currency: p_currency || "BRL", invite_code: code, archived: false, created_by: uid, created_at: t, memberUids: [uid] });
    b.set(doc(db, "memberships", `${gid}_${uid}`), { group_id: gid, user_id: uid, member_id: meuId, role: "admin" });
    b.set(doc(db, "members", meuId), { group_id: gid, user_id: uid, name: String(p_my_name || "Eu").trim().slice(0, 40) || "Eu", role: "admin", is_child: false, share: 1, allowance: null, created_at: t });
    outros.forEach(({ id, ...m }) => b.set(doc(db, "members", id), m));
    b.set(doc(db, "invites", code), { group_id: gid, name: nome, kind: p_kind, emoji, open: outros.filter((o) => !o.is_child).map((o) => ({ id: o.id, name: o.name })) });
    await b.commit();
    return gid;
  },

  async group_preview({ p_code }) {
    const code = String(p_code || "").trim().toUpperCase();
    const s = await getDoc(doc(db, "invites", code));
    if (!s.exists()) return null;
    const inv = s.data();
    const ja = (await getDoc(doc(db, "memberships", `${inv.group_id}_${uidAtual()}`))).exists();
    return { id: inv.group_id, name: inv.name, kind: inv.kind, emoji: inv.emoji, already: ja, open: inv.open || [] };
  },

  async join_group({ p_code, p_name, p_claim }) {
    const uid = uidAtual();
    if (!uid) throw { message: "Faça login para entrar no grupo" };
    const code = String(p_code || "").trim().toUpperCase();
    const inv = await getDoc(doc(db, "invites", code));
    if (!inv.exists()) throw { message: "Código de convite não encontrado" };
    const gid = inv.data().group_id;
    const shipRef = doc(db, "memberships", `${gid}_${uid}`);
    if ((await getDoc(shipRef)).exists()) return gid;
    const open = inv.data().open || [];
    const b = writeBatch(db);
    let mid;
    if (p_claim && open.some((o) => o.id === p_claim)) {
      mid = p_claim;
      b.update(doc(db, "members", mid), { user_id: uid, join_code: code });
    } else {
      mid = novoId("members");
      b.set(doc(db, "members", mid), { group_id: gid, user_id: uid, name: String(p_name || "").trim().slice(0, 40) || "Membro", role: "membro", is_child: false, share: 1, allowance: null, created_at: agora(), join_code: code });
    }
    b.set(shipRef, { group_id: gid, user_id: uid, member_id: mid, role: "membro" });
    b.update(doc(db, "groups", gid), { memberUids: arrayUnion(uid) });
    b.update(doc(db, "invites", code), { open: open.filter((o) => o.id !== mid) });
    await b.commit();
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
    const eu = await getDoc(doc(db, "members", member_id));
    if (g.exists() && eu.exists()) {
      const invRef = doc(db, "invites", g.data().invite_code);
      const inv = await getDoc(invRef);
      const open = (inv.exists() && inv.data().open) || [];
      if (!eu.data().is_child && !open.some((o) => o.id === member_id)) b.update(invRef, { open: [...open, { id: member_id, name: eu.data().name }] });
    }
    b.update(doc(db, "members", member_id), { user_id: null, role: "membro" });
    b.update(doc(db, "groups", gid), { memberUids: arrayRemove(uid) });
    b.delete(shipRef);
    await b.commit();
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
        tx.update(ref, dados);
      });
      return p.p_id;
    }
    const occ = p.p_recurring ? `${String(p.p_occurrence).slice(0, 7)}-01` : null;
    // Parcela de conta fixa: um documento por mês (id fixo), para duas pessoas não pagarem a mesma conta.
    const id = p.p_recurring ? `${p.p_recurring}_${occ.slice(0, 7)}` : novoId("expenses");
    await runTransaction(db, async (tx) => {
      const ref = doc(db, "expenses", id);
      if (p.p_recurring && (await tx.get(ref)).exists()) throw { message: "duplicate key" };
      tx.set(ref, { ...dados, recurring_id: p.p_recurring || null, occurrence: occ, created_by: uid, created_at: agora() });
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
