import React, { useState, useEffect } from "react";
import { avisos } from "../lib/nuvem.js";
import { Icon, ConfirmX, todayStr, fmtDate } from "../shared.jsx";
import { lerCentavos, lerTaxa, formatarCentavos as reais, centavosParaCampo } from "./motor/dinheiro.mjs";
import { CANAIS, RESPOSTAS, canalDe, respostaDe, validarRegistro, normalizarRegistro, historicoNeg, validarAcordo } from "./motor/negociacoes.mjs";

/* ============================================================
   Sair das Dívidas — negociações, acordos e lembretes
   As regras ficam em ./motor/negociacoes.mjs. Os registros ficam em data.debtNegs.
   ============================================================ */

export const ncss = `
.ng-item{padding:12px 0;border-top:1px solid var(--line-2)}
.ng-item:first-child{border-top:0;padding-top:0}
.ng-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;color:var(--muted)}
.ng-txt{margin:6px 0 0;font-size:14px;color:var(--ink);white-space:pre-wrap}
.ng-prox{margin:6px 0 0;font-size:13px;color:var(--ink-2)}
.ng-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.ng-lem{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line-2)}
.ng-lem:first-child{border-top:0}
.ng-lem .t{flex:1;min-width:0;cursor:pointer;border:0;background:transparent;text-align:left;padding:0;color:inherit}
.ng-lem .t b{display:block}
.ng-lem .t span{display:block;font-size:12.5px;color:var(--muted)}
.ng-lem .quando{font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:99px;white-space:nowrap}
.ng-lem .quando.atrasado{background:var(--red-soft);color:var(--red)}
.ng-lem .quando.hoje{background:var(--amber-soft);color:var(--amber)}
.ng-lem .quando.em_breve{background:var(--line-2);color:var(--ink-2)}
.ng-ok{border:1px solid var(--line);background:var(--surface);border-radius:9px;padding:6px 10px;font-size:12.5px;font-weight:600;color:var(--green-ink)}
.ng-select{appearance:auto;padding-right:8px}
`;

const campo = (s) => (String(s).trim() === "" ? "" : s);
const quandoTxt = (l) => (l.quando === "atrasado" ? `atrasado ${-l.dias} ${l.dias === -1 ? "dia" : "dias"}` : l.quando === "hoje" ? "hoje" : l.dias === 1 ? "amanhã" : `em ${l.dias} dias`);

function Cabecalho({ titulo, onVoltar }) {
  return (
    <div className="dv-head">
      <button type="button" className="dv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
      <h2>{titulo}</h2>
    </div>
  );
}

/* ---------- Avisos no celular (push) ----------
   ligado = a pessoa ativou em algum aparelho (fica nos dados da conta);
   o registro deste aparelho fica só nele (localStorage). */
const CHAVE_PUSH = "saldo-verde-push";
export function AvisosNoCelular({ ligado, datas, onLigar, notify }) {
  const [pode, setPode] = useState(null);
  const [token, setToken] = useState(() => { try { return localStorage.getItem(CHAVE_PUSH) || ""; } catch (e) { return ""; } });
  const [ocupado, setOcupado] = useState(false);
  const chave = datas.join(",");
  useEffect(() => { let vivo = true; avisos.suportado().then((s) => { if (vivo) setPode(s); }); return () => { vivo = false; }; }, []);
  /* mantém as datas da nuvem em dia, a partir de qualquer aparelho da conta */
  useEffect(() => { if (ligado && avisos.configurado()) avisos.gravarDatas(datas); }, [ligado, chave]);
  if (!avisos.configurado()) return null;

  const ativar = async () => {
    setOcupado(true);
    const r = await avisos.ativar(datas);
    setOcupado(false);
    if (r.token) { try { localStorage.setItem(CHAVE_PUSH, r.token); } catch (e) { /* segue */ } setToken(r.token); if (!ligado) onLigar(); notify("Avisos ativados neste aparelho."); }
    else notify(r.erro === "negado" ? "O aparelho não deu permissão para notificações." : "Não foi possível ativar os avisos agora.");
  };
  const desativar = async () => {
    setOcupado(true);
    await avisos.desativar(token);
    try { localStorage.removeItem(CHAVE_PUSH); } catch (e) { /* segue */ }
    setToken(""); setOcupado(false); notify("Avisos desativados neste aparelho.");
  };

  return (
    <div className="card">
      <div className="card-h" style={{ marginBottom: 6 }}><h2>Avisos no celular</h2>{token ? <small>ativados</small> : null}</div>
      {token ? (
        <>
          <p style={{ margin: "0 0 10px", color: "var(--ink-2)" }}>Este aparelho recebe uma notificação no dia de cada lembrete de negociação, por volta das 9h.</p>
          <button type="button" className="xbtn" disabled={ocupado} onClick={desativar}>Desativar neste aparelho</button>
        </>
      ) : pode === false ? (
        <p className="hint" style={{ margin: 0 }}>Este navegador não recebe notificações. No iPhone, instale o app na tela inicial (Compartilhar → Adicionar à Tela de Início) e abra por lá.</p>
      ) : (
        <>
          <p style={{ margin: "0 0 10px", color: "var(--ink-2)" }}>Receba uma notificação no dia de cada lembrete de negociação, mesmo com o app fechado.</p>
          <button type="button" className="btn" disabled={ocupado || pode === null} onClick={ativar}>{ocupado ? "Ativando…" : "Ativar avisos neste aparelho"}</button>
          <p className="hint" style={{ marginTop: 10 }}>Para avisar, só a <b>data</b> dos lembretes fica legível na nuvem. O aviso não mostra credor nem valor, e todo o resto continua embaralhado.</p>
        </>
      )}
    </div>
  );
}

/* ---------- Lembretes (tela principal das dívidas) ---------- */
export function Lembretes({ itens, onAbrir, onMarcar }) {
  if (!itens.length) return null;
  return (
    <div className="card">
      <div className="card-h" style={{ marginBottom: 4 }}><h2>Próximas ações</h2><small>negociações</small></div>
      {itens.map((l) => (
        <div className="ng-lem" key={l.id}>
          <button type="button" className="t" onClick={() => onAbrir(l)}>
            <b>{l.credor}</b>
            <span>{l.proximaAcao || "Retomar a negociação"} · {fmtDate(l.lembrete)}</span>
          </button>
          <span className={`quando ${l.quando}`}>{quandoTxt(l)}</span>
          <button type="button" className="ng-ok" onClick={() => onMarcar(l.id)} aria-label={`Marcar como feito: ${l.credor}`}>Feito</button>
        </div>
      ))}
    </div>
  );
}

/* ---------- Histórico de negociação (detalhe da dívida) ---------- */
export function SecaoNegociacoes({ divida, registros, onNovo, onEditar, onAcordo, onMarcar }) {
  const hist = historicoNeg(registros, divida.id);
  return (
    <div className="card">
      <div className="card-h"><h2>Negociações</h2><button className="btn sm" onClick={onNovo}>+ Registrar</button></div>
      {hist.length === 0 ? (
        <div className="empty"><b>Nenhuma negociação registrada</b>Anote cada contato com o credor: o que foi proposto, a resposta e o próximo passo. O app lembra você de retomar.</div>
      ) : hist.map((r) => {
        const resp = respostaDe(r.resposta);
        return (
          <div className="ng-item" key={r.id}>
            <div className="ng-top">
              <span>{fmtDate(r.data)} · {canalDe(r.canal).nome} · {r.quem === "eu" ? "proposta minha" : "proposta do credor"}</span>
              <i className={`dv-tag ${resp.cor}`} style={{ fontStyle: "normal" }}>{resp.nome}</i>
            </div>
            <p className="ng-txt">{r.proposta}</p>
            {(r.valorCent || r.parcelas) && <p className="ng-prox"><b className="num">{r.valorCent ? reais(r.valorCent) : ""}</b>{r.valorCent && r.parcelas ? " em " : ""}{r.parcelas ? `${r.parcelas} ${r.parcelas === 1 ? "parcela (à vista)" : "parcelas"}` : ""}</p>}
            {(r.proximaAcao || r.lembrete) && (
              <p className="ng-prox">➡️ {r.proximaAcao || "Retomar"}{r.lembrete ? ` · lembrete ${fmtDate(r.lembrete)}${r.lembreteFeito ? " (feito)" : ""}` : ""}</p>
            )}
            <div className="ng-acts">
              <button type="button" className="xbtn" onClick={() => onEditar(r)}>Editar</button>
              {r.lembrete && <button type="button" className="xbtn" onClick={() => onMarcar(r.id, !r.lembreteFeito)}>{r.lembreteFeito ? "Reabrir lembrete" : "Lembrete feito"}</button>}
              {r.resposta !== "recusada" && <button type="button" className="xbtn" onClick={() => onAcordo(r)}>Fechar acordo com isso</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Registrar ou editar um contato ---------- */
export function FormRegistro({ divida, registro, onSalvar, onExcluir, onVoltar }) {
  const hoje = todayStr();
  const [f, setF] = useState(registro
    ? { data: registro.data, quem: registro.quem, canal: registro.canal, proposta: registro.proposta, valor: registro.valorCent ? centavosParaCampo(registro.valorCent) : "", parcelas: registro.parcelas ? String(registro.parcelas) : "", resposta: registro.resposta, proximaAcao: registro.proximaAcao, lembrete: registro.lembrete }
    : { data: hoje, quem: "eu", canal: "whatsapp", proposta: "", valor: "", parcelas: "", resposta: "aguardando", proximaAcao: "", lembrete: "" });
  const [erros, setErros] = useState({});
  const set = (k) => (e) => { const v = e && e.target ? e.target.value : e; setF((x) => ({ ...x, [k]: v })); setErros({}); };
  const Erro = ({ k }) => (erros[k] ? <p className="err" role="alert">{erros[k]}</p> : null);

  const salvar = (e) => {
    e.preventDefault();
    const bruto = { ...f, dividaId: divida.id, valorCent: campo(f.valor) === "" ? "" : lerCentavos(f.valor), parcelas: campo(f.parcelas) === "" ? "" : Number(f.parcelas) };
    const er = validarRegistro(bruto, hoje);
    if (Object.keys(er).length) return setErros(er);
    onSalvar(normalizarRegistro(bruto, { id: Math.random().toString(36).slice(2, 8) + Date.now().toString(36), anterior: registro }));
  };

  return (
    <form className="card form" onSubmit={salvar} noValidate>
      <Cabecalho titulo={`Negociação com ${divida.credor}`} onVoltar={onVoltar} />
      <div className="fgrid">
        <div className="field"><label htmlFor="ng-data">Data do contato</label>
          <input id="ng-data" type="date" className="input" value={f.data} max={hoje} onChange={set("data")} /><Erro k="data" /></div>
        <div className="field"><label htmlFor="ng-canal">Por onde</label>
          <select id="ng-canal" className="input ng-select" value={f.canal} onChange={set("canal")}>{CANAIS.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></div>
      </div>
      <div className="field">
        <span className="flabel">Quem fez a proposta?</span>
        <div className="seg" role="group" aria-label="Quem fez a proposta">
          <button type="button" className={f.quem === "eu" ? "on" : ""} onClick={() => set("quem")("eu")} aria-pressed={f.quem === "eu"}>Eu</button>
          <button type="button" className={f.quem === "credor" ? "on" : ""} onClick={() => set("quem")("credor")} aria-pressed={f.quem === "credor"}>O credor</button>
        </div>
      </div>
      <div className="field"><label htmlFor="ng-prop">O que foi proposto ou conversado</label>
        <textarea id="ng-prop" className="input dv-area" value={f.proposta} onChange={set("proposta")} maxLength={500} placeholder="Ex.: Pedi desconto para pagar à vista; o atendente ofereceu 40%." /><Erro k="proposta" /></div>
      <div className="fgrid">
        <div className="field"><label htmlFor="ng-valor">Valor proposto (R$) · opcional</label>
          <input id="ng-valor" className="input num" inputMode="decimal" value={f.valor} onChange={set("valor")} placeholder={centavosParaCampo(divida.saldoCent)} autoComplete="off" /><Erro k="valorCent" /></div>
        <div className="field"><label htmlFor="ng-parc">Em quantas parcelas · opcional</label>
          <input id="ng-parc" className="input num" inputMode="numeric" value={f.parcelas} onChange={(e) => set("parcelas")(e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="1 = à vista" autoComplete="off" /><Erro k="parcelas" /></div>
      </div>
      <div className="field">
        <span className="flabel">Resposta</span>
        <div className="chips dv-chips">{RESPOSTAS.map((r) => <button type="button" key={r.id} className={`chip${f.resposta === r.id ? " on" : ""}`} aria-pressed={f.resposta === r.id} onClick={() => set("resposta")(r.id)}>{r.nome}</button>)}</div>
      </div>
      <div className="fgrid">
        <div className="field"><label htmlFor="ng-prox">Próxima ação · opcional</label>
          <input id="ng-prox" className="input" value={f.proximaAcao} onChange={set("proximaAcao")} maxLength={200} placeholder="Ex.: Ligar de novo pedindo 50%" autoComplete="off" /></div>
        <div className="field"><label htmlFor="ng-lem">Lembrar em · opcional</label>
          <input id="ng-lem" type="date" className="input" value={f.lembrete} min={f.data || hoje} onChange={set("lembrete")} /><Erro k="lembrete" /></div>
      </div>
      <div className="dv-acts">
        <button type="submit" className="btn">{registro ? "Salvar alterações" : "Salvar negociação"}</button>
        {registro && <ConfirmX label="Excluir" confirmLabel="Confirmar exclusão" onConfirm={() => onExcluir(registro)} />}
      </div>
    </form>
  );
}

/* ---------- Fechar acordo: as novas condições da dívida ---------- */
export function FormAcordo({ divida, registro, onSalvar, onVoltar }) {
  const [f, setF] = useState({
    valor: registro && registro.valorCent ? centavosParaCampo(registro.valorCent) : "",
    parcelas: registro && registro.parcelas ? String(registro.parcelas) : "1",
    taxa: "", dia: divida.diaVenc ? String(divida.diaVenc) : "",
  });
  const [erros, setErros] = useState({});
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErros({}); };
  const a = { valorCent: lerCentavos(f.valor), parcelas: Number(f.parcelas), taxaMes: campo(f.taxa) === "" ? "" : lerTaxa(f.taxa), diaVenc: campo(f.dia) === "" ? "" : Number(f.dia) };
  const ok = Object.keys(validarAcordo(divida, a)).length === 0;
  const desconto = ok ? divida.saldoCent - a.valorCent : 0;
  const Erro = ({ k }) => (erros[k] ? <p className="err" role="alert">{erros[k]}</p> : null);

  const salvar = (e) => {
    e.preventDefault();
    const er = validarAcordo(divida, a);
    if (Object.keys(er).length) return setErros(er);
    onSalvar(a);
  };

  return (
    <form className="card form" onSubmit={salvar} noValidate>
      <Cabecalho titulo={`Acordo com ${divida.credor}`} onVoltar={onVoltar} />
      <p className="hint" style={{ marginTop: -8 }}>Hoje você deve <b className="num">{reais(divida.saldoCent)}</b>. Ao salvar, a dívida passa a seguir as condições do acordo e fica como "Em acordo".</p>
      <div className="fgrid">
        <div className="field"><label htmlFor="ac-valor">Valor total do acordo (R$)</label>
          <input id="ac-valor" className="input num" inputMode="decimal" value={f.valor} onChange={set("valor")} placeholder="0,00" autoComplete="off" /><Erro k="valorCent" /></div>
        <div className="field"><label htmlFor="ac-parc">Número de parcelas</label>
          <input id="ac-parc" className="input num" inputMode="numeric" value={f.parcelas} onChange={(e) => { setF((x) => ({ ...x, parcelas: e.target.value.replace(/\D/g, "").slice(0, 3) })); setErros({}); }} autoComplete="off" /><Erro k="parcelas" /></div>
      </div>
      <div className="fgrid">
        <div className="field"><label htmlFor="ac-taxa">Juros do acordo ao mês (%) · opcional</label>
          <input id="ac-taxa" className="input num" inputMode="decimal" value={f.taxa} onChange={set("taxa")} placeholder="Sem juros" autoComplete="off" /><Erro k="taxaMes" /></div>
        <div className="field"><label htmlFor="ac-dia">Dia do vencimento</label>
          <input id="ac-dia" className="input num" inputMode="numeric" value={f.dia} onChange={(e) => { setF((x) => ({ ...x, dia: e.target.value.replace(/\D/g, "").slice(0, 2) })); setErros({}); }} placeholder="1 a 31" autoComplete="off" /><Erro k="diaVenc" /></div>
      </div>
      {ok && (
        <div className="dv-calc">
          {a.parcelas === 1 ? <>Pagamento único de <b className="num">{reais(a.valorCent)}</b>.</> : <>{a.parcelas} parcelas de <b className="num">{reais(Math.ceil(a.valorCent / a.parcelas))}</b>.</>}
          {desconto > 0 && <> Desconto de <b className="num">{reais(desconto)}</b> sobre o que você deve hoje.</>}
          {desconto < 0 && <> O acordo é <b className="num">{reais(-desconto)}</b> maior do que você deve hoje.</>}
        </div>
      )}
      <button type="submit" className="btn">Salvar acordo</button>
      <p className="hint">Guarde o comprovante do acordo e confira se as condições foram passadas por escrito.</p>
    </form>
  );
}
