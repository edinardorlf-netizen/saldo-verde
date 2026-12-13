import React, { useState, useEffect, useRef } from "react";
import { sb } from "./lib/nuvem.js";
import { criarCofre, abrirComSenha, trocarSenha, limparCodigo } from "./cofre/cofre.mjs";
import { lerChaves, gravarChaves, guardarChave, lerChave, esquecerChaves } from "./cofre/navegador.js";

/* ============================================================
   Portão de entrada
   Ninguém usa o app sem entrar na conta. Depois do login, a senha
   destranca o cofre: a chave que cifra os dados no aparelho antes
   de irem para a nuvem (ver src/cofre/cofre.mjs).
   A senha nunca é guardada; a chave fica no navegador sem poder
   ser extraída, para não pedir a senha a cada abertura.
   ============================================================ */

export const SENHA_MINIMA = 8;

const pcss = `
.pt{min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:calc(24px + env(safe-area-inset-top,0px)) 16px calc(24px + env(safe-area-inset-bottom,0px))}
.pt-box{width:100%;max-width:420px;display:flex;flex-direction:column;gap:16px}
.pt-brand{display:flex;align-items:center;justify-content:center;gap:10px;font-weight:800;font-size:20px;letter-spacing:-.02em}
.pt-brand .brand-mark{width:36px;height:36px}
.pt h1{margin:0;font-size:20px;letter-spacing:-.02em}
.pt p{margin:0;color:var(--ink-2)}
.pt .seg{display:flex}
.pt .seg button{flex:1}
.pt-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:18px;font-weight:700;letter-spacing:.04em;text-align:center;background:var(--green-tint);border:1.5px dashed #B9DEC9;border-radius:12px;padding:16px 10px;line-height:1.7;word-spacing:.2em;user-select:all}
.pt-check{display:flex;gap:10px;align-items:flex-start;font-size:13.5px;color:var(--ink-2)}
.pt-check input{width:20px;height:20px;flex:none;accent-color:var(--green);margin-top:1px}
.pt-warn{background:var(--amber-soft);border:1px solid #F3DFB5;color:#6B4A12;border-radius:12px;padding:12px 14px;font-size:13px}
.pt-link{border:0;background:transparent;color:var(--green-ink);font-weight:600;padding:6px 0;text-align:left}
.pt-senha{position:relative}
.pt-senha .input{padding-right:46px}
.pt-olho{position:absolute;right:2px;top:50%;transform:translateY(-50%);width:42px;height:42px;border:0;background:transparent;color:var(--muted);display:grid;place-items:center;border-radius:9px}
.pt-olho:hover{color:var(--ink)}
.pt-foot{font-size:12.5px;color:var(--muted);text-align:center}
.pt-ou{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12px}
.pt-ou::before,.pt-ou::after{content:"";flex:1;height:1px;background:var(--line)}
.pt-google{display:flex;align-items:center;justify-content:center;gap:10px;height:44px;border:1px solid var(--line);border-radius:11px;background:var(--surface);font-weight:600;color:var(--ink)}
.pt-google:hover{background:var(--line-2)}
.pt-google:disabled{opacity:.6}
.pt-spin{color:var(--muted);text-align:center;padding:40px 0}
`;

function mensagem(e) {
  const m = String((e && e.message) || e || "");
  if (e && e.name === "ErroCofre") return m;
  if (/Invalid login credentials/i.test(m)) return "E-mail ou senha incorretos.";
  if (/already registered/i.test(m)) return "Este e-mail já tem conta. Use a aba Entrar.";
  if (/invalid email/i.test(m)) return "Confira o e-mail digitado.";
  if (/at least 6/i.test(m)) return `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`;
  if (/login cancelado/i.test(m)) return "Login com Google cancelado.";
  if (/provedor desativado/i.test(m)) return "O login com Google ainda não está ativado neste app.";
  if (/dominio nao autorizado/i.test(m)) return "Este endereço do app não está autorizado para login com Google.";
  if (/conta com outro metodo/i.test(m)) return "Este e-mail já tem conta com outro tipo de login. Entre com e-mail e senha.";
  if (/too many requests/i.test(m)) return "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
  if (/Failed to fetch|Sem internet|offline|unavailable/i.test(m) || (e && e.rede)) return "Sem internet. Conecte-se e tente de novo.";
  if (/permission/i.test(m)) return "O servidor recusou a operação. Atualize o app e tente de novo.";
  return "Não foi possível concluir. Tente de novo.";
}

function Marca() {
  return (
    <div className="pt-brand">
      <span className="brand-mark">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 17 10 11l4 4 6-7" /><path d="M15 8h5v5" /></svg>
      </span>
      Saldo Verde
    </div>
  );
}

function Moldura({ children }) {
  return (
    <div className="pt">
      <style>{pcss}</style>
      <div className="pt-box">
        <Marca />
        {children}
        <p className="pt-foot">Seus dados são embaralhados neste aparelho antes de irem para a nuvem. Só você consegue ler.</p>
        <p className="pt-foot">Um app da <b>Auraxis</b></p>
      </div>
    </div>
  );
}

/* ---------- Entrar / criar conta / esqueci a senha ---------- */
const LogoGoogle = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.400 13.600 17.700 9.500 24 9.500z" />
    <path fill="#4285F4" d="M46.500 24.500c0-1.600-.100-3.100-.400-4.500H24v9h12.700c-.600 3-2.300 5.500-4.800 7.200l7.700 6c4.500-4.200 6.900-10.300 6.900-17.700z" />
    <path fill="#FBBC05" d="M10.500 28.700c-.500-1.500-.800-3.100-.800-4.700s.300-3.200.800-4.700l-7.900-6.100C.900 16.500 0 20.100 0 24s.900 7.500 2.600 10.800l7.900-6.100z" />
    <path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-5 2.300-8.200 2.300-6.300 0-11.600-4.100-13.500-9.800l-7.900 6.100C6.500 42.600 14.600 48 24 48z" />
  </svg>
);

function Entrada({ onEntrar, onCriar, onGoogle, ocupado, erro, limparErro }) {
  const [modo, setModo] = useState("entrar"); /* entrar | criar | esqueci */
  const [f, setF] = useState({ nome: "", email: "", senha: "", senha2: "" });
  const [local, setLocal] = useState("");
  const [enviado, setEnviado] = useState(false);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setLocal(""); limparErro(); };
  const trocar = (m) => { setModo(m); setLocal(""); limparErro(); setEnviado(false); };

  const enviar = async (e) => {
    e.preventDefault();
    const email = f.email.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setLocal("Confira o e-mail digitado.");
    if (modo === "esqueci") {
      const { error } = await sb.auth.resetPasswordForEmail(email);
      if (error) return setLocal(mensagem(error));
      return setEnviado(true);
    }
    if (modo === "criar") {
      if (!f.nome.trim()) return setLocal("Diga como podemos chamar você.");
      if (f.senha.length < SENHA_MINIMA) return setLocal(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`);
      if (f.senha !== f.senha2) return setLocal("As duas senhas não são iguais.");
      return onCriar({ nome: f.nome.trim(), email, senha: f.senha });
    }
    if (!f.senha) return setLocal("Digite a senha.");
    onEntrar({ email, senha: f.senha });
  };

  return (
    <form className="card form" onSubmit={enviar} noValidate>
      {modo !== "esqueci" ? (
        <div className="seg" role="tablist">
          <button type="button" className={modo === "entrar" ? "on" : ""} onClick={() => trocar("entrar")}>Entrar</button>
          <button type="button" className={modo === "criar" ? "on" : ""} onClick={() => trocar("criar")}>Criar conta</button>
        </div>
      ) : (
        <><h1>Esqueci minha senha</h1><p>Enviaremos um link para você criar uma senha nova. Depois, o app vai pedir o seu <b>código de recuperação</b> para reabrir os dados.</p></>
      )}

      {modo === "criar" && (
        <div className="field"><label htmlFor="pt-nome">Seu nome</label>
          <input id="pt-nome" className="input" value={f.nome} onChange={set("nome")} maxLength={40} autoComplete="name" /></div>
      )}
      <div className="field"><label htmlFor="pt-email">E-mail</label>
        <input id="pt-email" className="input" type="email" inputMode="email" value={f.email} onChange={set("email")} autoComplete="email" autoCapitalize="none" /></div>
      {modo !== "esqueci" && (
        <div className="field"><label htmlFor="pt-senha">Senha</label>
          <Senha id="pt-senha" value={f.senha} onChange={set("senha")} autoComplete={modo === "criar" ? "new-password" : "current-password"} />
          {modo === "criar" && <p className="hint">Pelo menos {SENHA_MINIMA} caracteres. Ela também protege os seus dados.</p>}</div>
      )}
      {modo === "criar" && (
        <div className="field"><label htmlFor="pt-senha2">Repita a senha</label>
          <Senha id="pt-senha2" value={f.senha2} onChange={set("senha2")} autoComplete="new-password" /></div>
      )}

      {(local || erro) && <p className="err" role="alert">{local || erro}</p>}
      {enviado && <p className="hint" role="status">Se este e-mail tiver conta, o link chega em instantes. Confira também o spam.</p>}

      <button className="btn" disabled={ocupado}>{ocupado ? "Aguarde…" : modo === "entrar" ? "Entrar" : modo === "criar" ? "Criar conta" : "Enviar link"}</button>
      {modo !== "esqueci" && (
        <>
          <div className="pt-ou">ou</div>
          <button type="button" className="pt-google" onClick={onGoogle} disabled={ocupado}><LogoGoogle />{modo === "criar" ? "Criar conta com Google" : "Entrar com Google"}</button>
        </>
      )}
      {modo === "entrar" && <button type="button" className="pt-link" onClick={() => trocar("esqueci")}>Esqueci minha senha</button>}
      {modo === "esqueci" && <button type="button" className="pt-link" onClick={() => trocar("entrar")}>Voltar para entrar</button>}
    </form>
  );
}

/* ---------- Sessão aberta, mas o cofre está trancado neste aparelho ---------- */
function ConfirmarSenha({ email, onConfirmar, onSair, ocupado, erro }) {
  const [senha, setSenha] = useState("");
  return (
    <form className="card form" onSubmit={(e) => { e.preventDefault(); if (senha) onConfirmar(senha); }}>
      <h1>Destrancar seus dados</h1>
      <p>Você está conectado como <b>{email}</b>. Digite sua senha para abrir seus dados neste aparelho.</p>
      <div className="field"><label htmlFor="pt-conf">Senha</label>
        <Senha id="pt-conf" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" autoFocus /></div>
      {erro && <p className="err" role="alert">{erro}</p>}
      <button className="btn" disabled={ocupado || !senha}>{ocupado ? "Aguarde…" : "Destrancar"}</button>
      <button type="button" className="pt-link" onClick={onSair}>Sair desta conta</button>
    </form>
  );
}

/* ---------- Conta Google: o login não tem senha, então os dados têm uma senha própria ---------- */
function SenhaDosDados({ email, nova, onUsar, onEsqueci, onSair, ocupado, erro }) {
  const [senha, setSenha] = useState("");
  const [senha2, setSenha2] = useState("");
  const [local, setLocal] = useState("");
  const enviar = (e) => {
    e.preventDefault();
    if (nova && senha.length < SENHA_MINIMA) return setLocal(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`);
    if (nova && senha !== senha2) return setLocal("As duas senhas não são iguais.");
    if (senha) onUsar(senha);
  };
  return (
    <form className="card form" onSubmit={enviar}>
      <h1>{nova ? "Crie a senha dos seus dados" : "Digite a senha dos seus dados"}</h1>
      <p>Você entrou com o Google como <b>{email}</b>. {nova
        ? "Seus dados financeiros são embaralhados com uma senha que só você conhece. Nem o Google nem o Saldo Verde têm acesso a ela."
        : "Informe a senha dos dados para abri-los neste aparelho. Se a conta foi criada com e-mail e senha, é aquela mesma senha."}</p>
      <div className="field"><label htmlFor="pt-sd">Senha dos dados</label>
        <Senha id="pt-sd" value={senha} onChange={(e) => { setSenha(e.target.value); setLocal(""); }} autoComplete={nova ? "new-password" : "current-password"} autoFocus />
        {nova && <p className="hint">Pelo menos {SENHA_MINIMA} caracteres. Não precisa ser a senha do Google (e é melhor que não seja).</p>}</div>
      {nova && (
        <div className="field"><label htmlFor="pt-sd2">Repita a senha</label>
          <Senha id="pt-sd2" value={senha2} onChange={(e) => { setSenha2(e.target.value); setLocal(""); }} autoComplete="new-password" /></div>
      )}
      {(local || erro) && <p className="err" role="alert">{local || erro}</p>}
      <button className="btn" disabled={ocupado || !senha}>{ocupado ? "Aguarde…" : nova ? "Proteger meus dados" : "Destrancar"}</button>
      {!nova && <button type="button" className="pt-link" onClick={onEsqueci}>Esqueci a senha dos dados</button>}
      <button type="button" className="pt-link" onClick={onSair}>Sair desta conta</button>
    </form>
  );
}

/* ---------- Conta nova: mostrar o código de recuperação uma única vez ---------- */
function MostrarCodigo({ codigo, onContinuar }) {
  const [ok, setOk] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => { try { await navigator.clipboard.writeText(codigo); setCopiado(true); } catch (e) { /* o usuário copia à mão */ } };
  return (
    <div className="card form">
      <h1>Guarde seu código de recuperação</h1>
      <p>Seus dados são protegidos pela sua senha. Se um dia você esquecer a senha, <b>só este código</b> reabre os dados.</p>
      <div className="pt-code" aria-label="Código de recuperação">{codigo.replace(/-/g, " ")}</div>
      <button type="button" className="btn ghost" style={{ height: 42 }} onClick={copiar}>{copiado ? "Copiado ✓" : "Copiar código"}</button>
      <div className="pt-warn">Anote em papel ou guarde em um gerenciador de senhas. Ele aparece <b>só agora</b>. Sem a senha e sem o código, ninguém consegue recuperar os dados, nem a equipe do Saldo Verde.</div>
      <label className="pt-check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />Já guardei o código em um lugar seguro.</label>
      <button className="btn" disabled={!ok} onClick={onContinuar}>Continuar</button>
    </div>
  );
}

/* ---------- A senha da conta mudou (redefinida por e-mail): pedir o código ---------- */
function PedirCodigo({ onUsar, onSair, ocupado, erro, comSenhaNova }) {
  const [codigo, setCodigo] = useState("");
  const [nova, setNova] = useState("");
  const valido = !!limparCodigo(codigo) && (!comSenhaNova || nova.length >= SENHA_MINIMA);
  return (
    <form className="card form" onSubmit={(e) => { e.preventDefault(); if (valido) onUsar(codigo, nova); }}>
      <h1>Digite o código de recuperação</h1>
      <p>{comSenhaNova
        ? "Informe o código de recuperação que você guardou ao criar a conta e escolha uma nova senha para os dados."
        : "A senha desta conta foi trocada, e os dados ainda estão trancados com a senha antiga. Informe o código de recuperação que você guardou ao criar a conta."}</p>
      <div className="field"><label htmlFor="pt-cod">Código de recuperação (24 letras e números)</label>
        <input id="pt-cod" className="input" value={codigo} onChange={(e) => setCodigo(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" /></div>
      {comSenhaNova && (
        <div className="field"><label htmlFor="pt-codn">Nova senha dos dados</label>
          <Senha id="pt-codn" value={nova} onChange={(e) => setNova(e.target.value)} autoComplete="new-password" />
          <p className="hint">Pelo menos {SENHA_MINIMA} caracteres.</p></div>
      )}
      {erro && <p className="err" role="alert">{erro}</p>}
      <button className="btn" disabled={ocupado || !valido}>{ocupado ? "Aguarde…" : "Reabrir meus dados"}</button>
      <div className="pt-warn">{comSenhaNova
        ? "Sem a senha dos dados e sem o código, não é possível reabrir os dados. Ninguém consegue recuperá-los, nem a equipe do Saldo Verde."
        : "Sem o código não é possível reabrir os dados antigos. Se você lembrar da senha antiga, saia e peça um novo link de redefinição para voltar a usá-la."}</div>
      <button type="button" className="pt-link" onClick={onSair}>Sair desta conta</button>
    </form>
  );
}

/* ============================================================
   Portão: decide qual tela mostrar e entrega a conta destrancada
   children({ uid, email, nome, chave, sair })
   ============================================================ */
/* Campo de senha com o botão de olho para mostrar ou esconder o que foi digitado. */
function Senha(props) {
  const [ver, setVer] = useState(false);
  return (
    <div className="pt-senha">
      <input className="input" type={ver ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...props} />
      <button type="button" className="pt-olho" onClick={() => setVer(!ver)} aria-label={ver ? "Esconder a senha" : "Mostrar a senha"} aria-pressed={ver} title={ver ? "Esconder a senha" : "Mostrar a senha"}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {ver && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </div>
  );
}

export function Portao({ children }) {
  const [fase, setFase] = useState("carregando"); /* carregando | entrar | confirmar | dados | codigo | recuperar | pronto */
  const [sessao, setSessao] = useState(null);
  const [chave, setChave] = useState(null);
  const [codigoNovo, setCodigoNovo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const emCurso = useRef(false);     /* um login/cadastro feito por esta tela está em andamento */
  const pendente = useRef(null);     /* { chaves, senha } enquanto esperamos o código de recuperação */
  const [cofreGoogle, setCofreGoogle] = useState(null); /* conta Google: { chaves } já lidas (chaves null = conta nova) */

  useEffect(() => {
    if (!sb) return;
    let vivo = true;
    const aoMudar = async (s) => {
      if (!vivo || emCurso.current) return;
      if (!s) { await esquecerChaves(); if (vivo) { setSessao(null); setChave(null); setFase("entrar"); } return; }
      const guardada = await lerChave(s.user.id);
      if (!vivo || emCurso.current) return;
      setSessao(s);
if (guardada) { setChave(guardada); setFase((f) => (f === "codigo" || f === "recuperar" ? f : "pronto")); }
      else if (s.user.temSenha) setFase((f) => (f === "pronto" ? f : "confirmar"));
      else { try { await prepararGoogle(s); } catch (e) { if (vivo) { setErro(mensagem(e)); setCofreGoogle(null); setFase("dados"); } } }
    };
    sb.auth.redirectResult().then(({ error }) => { if (vivo && error) setErro(mensagem(error)); });
    sb.auth.getSession().then(({ data }) => aoMudar(data.session || null));
    const { data: sub } = sb.auth.onAuthStateChange((_ev, s) => aoMudar(s || null));
    return () => { vivo = false; sub.subscription.unsubscribe(); };
  }, []);

  /* Com a sessão aberta e a senha em mãos: abre (ou cria) o cofre. */
  const destrancar = async (s, senha) => {
    const uid = s.user.id;
    const chaves = await lerChaves(uid);
    if (!chaves) {
      const novo = await criarCofre(senha, uid);
      await gravarChaves(uid, novo.chaves);
      await guardarChave(uid, novo.chave);
      setSessao(s); setChave(novo.chave); setCodigoNovo(novo.codigoRecuperacao); setFase("codigo");
      return;
    }
    try {
      const k = await abrirComSenha(chaves, senha, uid);
      await guardarChave(uid, k);
      setSessao(s); setChave(k); setFase("pronto");
    } catch (e) {
      if (e && e.codigo === "senha_errada") { pendente.current = { chaves, senha }; setSessao(s); setFase("recuperar"); return; }
      throw e;
    }
  };

  /* Conta Google: descobre se já existe cofre e mostra a tela da senha dos dados. */
  const prepararGoogle = async (s) => {
    const chaves = await lerChaves(s.user.id);
    setSessao(s); setCofreGoogle({ chaves }); setFase("dados");
  };

  const tentar = async (fn) => {
    setErro(""); setOcupado(true); emCurso.current = true;
    try { await fn(); } catch (e) { setErro(mensagem(e)); } finally { emCurso.current = false; setOcupado(false); }
  };

  const entrar = ({ email, senha }) => tentar(async () => {
    const { data, error } = await sb.auth.signInWithPassword({ email, password: senha });
    if (error) throw error;
    await destrancar(data.session, senha);
  });

  const criar = ({ nome, email, senha }) => tentar(async () => {
    const { data, error } = await sb.auth.signUp({ email, password: senha, options: { data: { name: nome } } });
    if (error) throw error;
    await destrancar(data.session, senha);
  });

  const google = () => tentar(async () => {
    const { data, error } = await sb.auth.signInWithGoogle();
    if (error) throw error;
    if (!data.session) return; /* indo para a página do Google */
    const guardada = await lerChave(data.session.user.id);
    if (guardada) { setSessao(data.session); setChave(guardada); setFase("pronto"); return; }
    if (data.session.user.temSenha) { setSessao(data.session); setFase("confirmar"); return; }
    await prepararGoogle(data.session);
  });

  /* conta Google: cria o cofre com a senha dos dados, ou abre o que já existe */
  const usarSenhaDosDados = (senha) => tentar(async () => {
    const uid = sessao.user.id;
    const chaves = cofreGoogle ? cofreGoogle.chaves : await lerChaves(uid);
    if (!cofreGoogle) setCofreGoogle({ chaves });
    if (!chaves) {
      const novo = await criarCofre(senha, uid);
      await gravarChaves(uid, novo.chaves);
      await guardarChave(uid, novo.chave);
      setChave(novo.chave); setCodigoNovo(novo.codigoRecuperacao); setFase("codigo");
      return;
    }
    try {
      const k = await abrirComSenha(chaves, senha, uid);
      await guardarChave(uid, k);
      setChave(k); setFase("pronto");
    } catch (e) {
      if (e && e.codigo === "senha_errada") throw Object.assign(new Error("Senha dos dados incorreta."), { name: "ErroCofre" });
      throw e;
    }
  });

  const esqueciSenhaDosDados = () => { setErro(""); pendente.current = { chaves: cofreGoogle.chaves, senha: null }; setFase("recuperar"); };

  /* confere a senha com o servidor antes de usá-la no cofre */
  const confirmar = (senha) => tentar(async () => {
    const { data, error } = await sb.auth.signInWithPassword({ email: sessao.user.email, password: senha });
    if (error) throw error;
    await destrancar(data.session, senha);
  });

  const usarCodigo = (codigo, senhaNova) => tentar(async () => {
    const uid = sessao.user.id;
    const { chaves, senha } = pendente.current;
    const r = await trocarSenha(chaves, { codigo }, senha || senhaNova, uid);
    await gravarChaves(uid, r.chaves);
    await guardarChave(uid, r.chave);
    pendente.current = null;
    setChave(r.chave); setFase("pronto");
  });

  const sair = async () => {
    pendente.current = null; setErro(""); setCofreGoogle(null);
    await esquecerChaves();
    await sb.auth.signOut();
    setSessao(null); setChave(null); setFase("entrar");
  };

  if (!sb) {
    return <Moldura><div className="card"><div className="empty"><b>App sem conexão com a nuvem</b>A configuração do Firebase não foi encontrada em config.js.</div></div></Moldura>;
  }
  if (fase === "pronto" && sessao && chave) {
    return children({ uid: sessao.user.id, email: sessao.user.email, nome: (sessao.user.user_metadata && sessao.user.user_metadata.name) || "", chave, sair });
  }
  return (
    <Moldura>
      {fase === "carregando" && <div className="pt-spin" role="status">Abrindo…</div>}
      {fase === "entrar" && <Entrada onEntrar={entrar} onCriar={criar} onGoogle={google} ocupado={ocupado} erro={erro} limparErro={() => setErro("")} />}
      {fase === "confirmar" && sessao && <ConfirmarSenha email={sessao.user.email} onConfirmar={confirmar} onSair={sair} ocupado={ocupado} erro={erro} />}
      {fase === "dados" && sessao && <SenhaDosDados email={sessao.user.email} nova={!!cofreGoogle && !cofreGoogle.chaves} onUsar={usarSenhaDosDados} onEsqueci={esqueciSenhaDosDados} onSair={sair} ocupado={ocupado} erro={erro} />}
      {fase === "codigo" && <MostrarCodigo codigo={codigoNovo} onContinuar={() => { setCodigoNovo(""); setFase("pronto"); }} />}
      {fase === "recuperar" && <PedirCodigo onUsar={usarCodigo} onSair={sair} ocupado={ocupado} erro={erro} comSenhaNova={!!pendente.current && !pendente.current.senha} />}
    </Moldura>
  );
}
