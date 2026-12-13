import React, { useState, useEffect } from "react";
import { Icon, ConfirmX, HBar, uid, todayStr, monthLabel } from "../shared.jsx";
import { lerCentavos, lerTaxa, formatarCentavos as reais, centavosParaCampo, formatarTaxa, taxaParaCampo } from "../dividas/motor/dinheiro.mjs";
import {
  TIPOS_INV, tipoInv, validarInvestimento, normalizarInvestimento, movimentar, resumoCarteira,
  projetar, mesesParaMeta, validarMeta, normalizarMeta, analisarMeta, excluirMeta, compararComDividas, somaMes, registrarMovimento, evolucaoDoPatrimonio,
} from "./motor/investimentos.mjs";

/* ============================================================
   Investimentos e metas — telas
   Os cálculos ficam em ./motor (funções puras, com testes).
   Os dados ficam em data.invest e data.goals.
   O app registra e calcula; não recomenda onde investir.
   ============================================================ */

const icss = `
.iv-total{font-size:30px;font-weight:800;letter-spacing:-.025em;line-height:1.15}
.iv-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:14px}
.iv-pat-l{display:grid;grid-template-columns:48px 1fr auto;gap:10px;align-items:center;padding:7px 0;border-top:1px solid var(--line-2);font-size:13px}
.iv-pat-l:first-child{border-top:0}
.iv-pat-l .m{color:var(--muted);font-weight:600}
.iv-pat-l .b{height:8px;border-radius:99px;background:var(--line-2);overflow:hidden}
.iv-pat-l .b i{display:block;height:100%;border-radius:99px;background:var(--green)}
.iv-pat-l .b i.neg{background:var(--red)}
.iv-pat-l .v{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.iv-pat-l .v.neg{color:var(--red)}
.iv-pat-l .v small{display:block;font-size:11.5px;font-weight:600}
.iv-pat-l .v small.pos{color:var(--green-ink)}
.iv-pat-l .v small.neg{color:var(--red)}
.iv-fact{background:var(--line-2);border-radius:12px;padding:10px 12px}
.iv-fact span{display:block;font-size:12px;color:var(--muted);font-weight:500}
.iv-fact b{font-size:16px;font-variant-numeric:tabular-nums}
.iv-fact.pos b{color:var(--green-ink)}
.iv-fact.neg b{color:var(--red)}
.iv-sec{margin-top:18px;padding-top:16px;border-top:1px solid var(--line-2)}
.iv-sec h3{margin:0 0 8px;font-size:13.5px;font-weight:700}
.iv-tipo{display:flex;align-items:center;gap:10px;font-size:13px;margin-top:8px}
.iv-tipo span{flex:none;width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.iv-tipo div{flex:1}
.iv-tipo b{flex:none;width:38px;text-align:right;font-variant-numeric:tabular-nums}
.iv-row{width:100%;border:0;background:transparent;text-align:left;cursor:pointer;border-top:1px solid var(--line-2)}
.iv-row:first-child{border-top:0}
.iv-row:hover .row-main b{color:var(--green-ink)}
.iv-row .row-main span{display:block;white-space:normal}
.iv-meta{border-top:1px solid var(--line-2);padding:14px 0}
.iv-meta:first-child{border-top:0;padding-top:0}
.iv-meta-h{display:flex;align-items:baseline;gap:10px;margin-bottom:8px}
.iv-meta-h b{flex:1;font-size:15px}
.iv-prog{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--muted);margin-bottom:6px}
.iv-nota{border-radius:10px;padding:10px 12px;font-size:13px;margin-top:10px;background:var(--line-2);color:var(--ink-2)}
.iv-nota.ok{background:var(--green-tint);border:1px solid var(--green-soft)}
.iv-nota.atencao{background:var(--amber-soft);border:1px solid #F3DFB5;color:#6B4A12}
.iv-nota b{color:inherit}
.iv-head{display:flex;align-items:center;gap:10px;margin-bottom:16px}
.iv-head h2{margin:0;font-size:17px;font-weight:700;flex:1}
.iv-back{border:0;background:var(--line-2);width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--ink-2)}
.iv-acts{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.iv-acts .btn{flex:1;min-width:140px}
.iv-chips .chip{min-height:38px}
.iv-lado{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.iv-select{appearance:auto;padding-right:8px}
.iv-aviso{font-size:12.5px;color:var(--muted);text-align:center;max-width:60ch;margin:4px auto 0;padding:0 8px}
@media (max-width:560px){.iv-total{font-size:26px}}
`;

const campoCent = (s) => (String(s).trim() === "" ? 0 : lerCentavos(s));
const campoTaxa = (s) => (String(s).trim() === "" ? 0 : lerTaxa(s));
const numero = (n) => Number.isFinite(n) && n >= 0;

function tempo(meses) {
  if (meses === 0) return "agora";
  const a = Math.floor(meses / 12), m = meses % 12;
  const pa = a ? `${a} ${a === 1 ? "ano" : "anos"}` : "", pm = m ? `${m} ${m === 1 ? "mês" : "meses"}` : "";
  return pa && pm ? `${pa} e ${pm}` : pa || pm;
}

function Aviso() {
  return <p className="iv-aviso">O Saldo Verde registra e faz contas para você se programar. Ele não recomenda investimentos, e as previsões são estimativas com os números que você informou: rendimentos reais variam e não são garantidos.</p>;
}

function Cabecalho({ titulo, onVoltar }) {
  return (
    <div className="iv-head">
      <button type="button" className="iv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
      <h2>{titulo}</h2>
    </div>
  );
}

/* ---------- Formulário de investimento ---------- */
function FormInvestimento({ inv, metas, onSalvar, onExcluir, onMovimentar, onVoltar }) {
  const [f, setF] = useState(inv
    ? { nome: inv.nome, tipo: inv.tipo, valor: centavosParaCampo(inv.valorCent), aplicado: centavosParaCampo(inv.aplicadoCent), taxa: taxaParaCampo(inv.taxaAno), metaId: inv.metaId || "" }
    : { nome: "", tipo: "renda_fixa", valor: "", aplicado: "", taxa: "", metaId: "" });
  const [erros, setErros] = useState({});
  const [mov, setMov] = useState("");
  const set = (k) => (e) => { const v = e && e.target ? e.target.value : e; setF((x) => ({ ...x, [k]: v })); setErros({}); };

  const salvar = (e) => {
    e.preventDefault();
    const bruto = { nome: f.nome, tipo: f.tipo, valorCent: lerCentavos(f.valor), aplicadoCent: f.aplicado.trim() === "" ? "" : lerCentavos(f.aplicado), taxaAno: f.taxa.trim() === "" ? "" : lerTaxa(f.taxa), metaId: f.metaId || null };
    const er = validarInvestimento(bruto);
    if (Object.keys(er).length) return setErros(er);
    onSalvar(normalizarInvestimento(bruto, { id: uid(), hoje: todayStr(), anterior: inv }));
  };
  const Erro = ({ k }) => (erros[k] ? <p className="err" role="alert">{erros[k]}</p> : null);
  const movCent = lerCentavos(mov);
  const movOk = Number.isFinite(movCent) && movCent > 0;

  return (
    <>
      <form className="card form" onSubmit={salvar} noValidate>
        <Cabecalho titulo={inv ? "Editar investimento" : "Novo investimento"} onVoltar={onVoltar} />
        <div className="field">
          <label htmlFor="iv-nome">Nome</label>
          <input id="iv-nome" className="input" value={f.nome} onChange={set("nome")} maxLength={60} placeholder="Ex.: Reserva, CDB do banco, Tesouro 2030" autoComplete="off" />
          <Erro k="nome" />
        </div>
        <div className="field">
          <span className="flabel">Tipo</span>
          <div className="chips iv-chips">
            {TIPOS_INV.map((t) => <button type="button" key={t.id} className={`chip${f.tipo === t.id ? " on" : ""}`} onClick={() => set("tipo")(t.id)} aria-pressed={f.tipo === t.id}><span>{t.emoji}</span>{t.nome}</button>)}
          </div>
          <Erro k="tipo" />
        </div>
        <div className="fgrid">
          <div className="field">
            <label htmlFor="iv-valor">Quanto vale hoje (R$)</label>
            <input id="iv-valor" className="input num" inputMode="decimal" value={f.valor} onChange={set("valor")} placeholder="0,00" autoComplete="off" />
            <Erro k="valorCent" />
          </div>
          <div className="field">
            <label htmlFor="iv-aplicado">Quanto você aplicou (R$) · opcional</label>
            <input id="iv-aplicado" className="input num" inputMode="decimal" value={f.aplicado} onChange={set("aplicado")} placeholder="Igual ao valor de hoje" autoComplete="off" />
            <p className="hint">O que saiu do seu bolso. A diferença para o valor de hoje é o rendimento.</p>
            <Erro k="aplicadoCent" />
          </div>
        </div>
        <div className="fgrid">
          <div className="field">
            <label htmlFor="iv-taxa">Rendimento esperado ao ano (%) · opcional</label>
            <input id="iv-taxa" className="input num" inputMode="decimal" value={f.taxa} onChange={set("taxa")} placeholder="Ex.: 10" autoComplete="off" />
            <Erro k="taxaAno" />
          </div>
          <div className="field">
            <label htmlFor="iv-meta">Faz parte de uma meta? · opcional</label>
            <select id="iv-meta" className="input iv-select" value={f.metaId} onChange={set("metaId")}>
              <option value="">Nenhuma</option>
              {metas.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </div>
        </div>
        <div className="iv-acts">
          <button type="submit" className="btn">{inv ? "Salvar alterações" : "Salvar investimento"}</button>
          {inv && <ConfirmX label="Excluir" confirmLabel="Confirmar exclusão" onConfirm={() => onExcluir(inv)} />}
        </div>
      </form>

      {inv && (
        <div className="card form">
          <div className="card-h" style={{ marginBottom: 0 }}><h2>Aporte ou resgate</h2><small>hoje: {reais(inv.valorCent)}</small></div>
          <div className="field">
            <label htmlFor="iv-mov">Valor (R$)</label>
            <input id="iv-mov" className="input num" inputMode="decimal" value={mov} onChange={(e) => setMov(e.target.value)} placeholder="0,00" autoComplete="off" />
            <p className="hint">Aporte soma ao valor de hoje e ao total aplicado; resgate diminui os dois. O movimento entra no seu mês como investimento: mexe no saldo, mas não conta como gasto nem como receita. Para desfazer, apague-o no Histórico.</p>
          </div>
          <div className="iv-acts">
            <button type="button" className="btn" disabled={!movOk} onClick={() => { onMovimentar(inv, movCent); setMov(""); }}>Registrar aporte</button>
            <button type="button" className="btn ghost" style={{ height: 44 }} disabled={!movOk || movCent > inv.valorCent} onClick={() => { onMovimentar(inv, -movCent); setMov(""); }}>Registrar resgate</button>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- O que a análise de uma meta diz, em frases ---------- */
function LeituraDaMeta({ meta, a }) {
  if (a.atingida) return <div className="iv-nota ok"><b>Meta alcançada. 🎉</b> Você já tem {reais(a.jaTemCent)}.</div>;
  return (
    <>
      {a.meses == null ? (
        <div className="iv-nota atencao">{meta.aporteMesCent > 0 ? "Com esse valor por mês, a meta leva mais de 100 anos." : "Informe quanto pretende investir por mês para ver em quanto tempo você chega lá."}</div>
      ) : (
        <div className="iv-nota ok">
          Investindo <b className="num">{reais(meta.aporteMesCent)}</b> por mês{meta.taxaAno > 0 ? <> a {formatarTaxa(meta.taxaAno)} ao ano</> : null}, você chega em <b>{tempo(a.meses)}</b> ({monthLabel(a.mesChegada).toLowerCase()}).
          {a.rendimentoAteLaCent > 0 && <><br />Até lá: {reais(a.aportarAteLaCent)} do seu bolso e {reais(a.rendimentoAteLaCent)} de rendimento.</>}
        </div>
      )}
      {a.prazo && (
        <div className={`iv-nota ${a.prazo.noPrazo ? "ok" : "atencao"}`}>
          Para chegar em <b>{monthLabel(a.prazo.mes).toLowerCase()}</b> ({tempo(a.prazo.meses)}), é preciso investir <b className="num">{reais(a.prazo.aporteNecessarioCent)}</b> por mês.
          {a.prazo.noPrazo ? " Você está no ritmo." : a.prazo.diferencaCent > 0 ? <> Faltam <b className="num">{reais(a.prazo.diferencaCent)}</b> por mês em relação ao que você planejou.</> : null}
        </div>
      )}
    </>
  );
}

/* ---------- Formulário de meta ---------- */
function FormMeta({ meta, investimentos, gastoMedio, onSalvar, onExcluir, onVoltar }) {
  const [f, setF] = useState(meta
    ? { nome: meta.nome, alvo: centavosParaCampo(meta.alvoCent), guardado: meta.guardadoCent ? centavosParaCampo(meta.guardadoCent) : "", aporte: meta.aporteMesCent ? centavosParaCampo(meta.aporteMesCent) : "", taxa: taxaParaCampo(meta.taxaAno), prazo: meta.prazo || "" }
    : { nome: "", alvo: "", guardado: "", aporte: "", taxa: "", prazo: "" });
  const [erros, setErros] = useState({});
  const set = (k) => (e) => { const v = e && e.target ? e.target.value : e; setF((x) => ({ ...x, [k]: v })); setErros({}); };
  const hoje = todayStr();
  const bruto = { nome: f.nome, alvoCent: lerCentavos(f.alvo), guardadoCent: campoCent(f.guardado), aporteMesCent: campoCent(f.aporte), taxaAno: campoTaxa(f.taxa), prazo: f.prazo };
  const previa = Number.isFinite(bruto.alvoCent) && bruto.alvoCent > 0 && numero(bruto.guardadoCent) && numero(bruto.aporteMesCent) && numero(bruto.taxaAno)
    ? normalizarMeta({ ...bruto, id: meta ? meta.id : "previa" }, { hoje }) : null;
  const reserva6 = Math.round((gastoMedio || 0) * 100) * 6;

  const salvar = (e) => {
    e.preventDefault();
    const er = validarMeta(bruto, hoje);
    if (Object.keys(er).length) return setErros(er);
    onSalvar(normalizarMeta(bruto, { id: uid(), hoje, anterior: meta }));
  };
  const Erro = ({ k }) => (erros[k] ? <p className="err" role="alert">{erros[k]}</p> : null);

  return (
    <form className="card form" onSubmit={salvar} noValidate>
      <Cabecalho titulo={meta ? "Editar meta" : "Nova meta"} onVoltar={onVoltar} />
      <div className="field">
        <label htmlFor="mt-nome">O que você quer alcançar?</label>
        <input id="mt-nome" className="input" value={f.nome} onChange={set("nome")} maxLength={60} placeholder="Ex.: Reserva de emergência, entrada da casa, viagem" autoComplete="off" />
        <Erro k="nome" />
      </div>
      {!meta && reserva6 > 0 && (
        <button type="button" className="btn ghost" style={{ height: "auto", minHeight: 42, padding: "8px 12px", whiteSpace: "normal", textAlign: "left" }} onClick={() => setF((x) => ({ ...x, nome: x.nome || "Reserva de emergência", alvo: centavosParaCampo(reserva6) }))}>
          🛟 Usar 6 meses do meu custo de vida como reserva de emergência ({reais(reserva6)})
        </button>
      )}
      <div className="fgrid">
        <div className="field">
          <label htmlFor="mt-alvo">Valor da meta (R$)</label>
          <input id="mt-alvo" className="input num" inputMode="decimal" value={f.alvo} onChange={set("alvo")} placeholder="0,00" autoComplete="off" />
          <Erro k="alvoCent" />
        </div>
        <div className="field">
          <label htmlFor="mt-guardado">Já tenho guardado (R$) · opcional</label>
          <input id="mt-guardado" className="input num" inputMode="decimal" value={f.guardado} onChange={set("guardado")} placeholder="0,00" autoComplete="off" />
          <p className="hint">Só o que não está nos investimentos cadastrados. Os investimentos ligados a esta meta já entram na conta.</p>
          <Erro k="guardadoCent" />
        </div>
      </div>
      <div className="fgrid">
        <div className="field">
          <label htmlFor="mt-aporte">Quanto pretendo investir por mês (R$)</label>
          <input id="mt-aporte" className="input num" inputMode="decimal" value={f.aporte} onChange={set("aporte")} placeholder="0,00" autoComplete="off" />
          <Erro k="aporteMesCent" />
        </div>
        <div className="field">
          <label htmlFor="mt-taxa">Rendimento esperado ao ano (%) · opcional</label>
          <input id="mt-taxa" className="input num" inputMode="decimal" value={f.taxa} onChange={set("taxa")} placeholder="Ex.: 10" autoComplete="off" />
          <p className="hint">Em branco, a conta é feita sem rendimento.</p>
          <Erro k="taxaAno" />
        </div>
      </div>
      <div className="fgrid">
        <div className="field">
          <label htmlFor="mt-prazo">Quero chegar até (mês) · opcional</label>
          <input id="mt-prazo" type="month" className="input" value={f.prazo} min={somaMes(hoje.slice(0, 7), 1)} onChange={set("prazo")} placeholder="AAAA-MM" />
          <Erro k="prazo" />
        </div>
      </div>

      {previa && <LeituraDaMeta meta={previa} a={analisarMeta(previa, investimentos, hoje)} />}

      <div className="iv-acts">
        <button type="submit" className="btn">{meta ? "Salvar alterações" : "Salvar meta"}</button>
        {meta && <ConfirmX label="Excluir meta" confirmLabel="Confirmar exclusão" onConfirm={() => onExcluir(meta)} />}
      </div>
    </form>
  );
}

/* ---------- Simulador livre ---------- */
function Simulador({ inicialCent }) {
  const [f, setF] = useState({ inicial: inicialCent > 0 ? centavosParaCampo(inicialCent) : "", aporte: "", taxa: "", anos: "5", alvo: "" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ini = campoCent(f.inicial), ap = campoCent(f.aporte), tx = campoTaxa(f.taxa), alvo = campoCent(f.alvo);
  const anos = Number(String(f.anos).replace(",", "."));
  const ok = numero(ini) && numero(ap) && numero(tx) && Number.isFinite(anos) && anos > 0 && anos <= 100 && (ini > 0 || ap > 0);
  const meses = Math.round(anos * 12);
  const p = ok ? projetar(ini, ap, tx, meses) : null;
  const ate = ok && numero(alvo) && alvo > 0 ? mesesParaMeta(ini, ap, tx, alvo) : undefined;
  return (
    <div className="card form">
      <div className="card-h" style={{ marginBottom: 0 }}><h2>Simulador</h2><small>não altera seus dados</small></div>
      <div className="fgrid">
        <div className="field"><label htmlFor="sm-ini">Começando com (R$)</label><input id="sm-ini" className="input num" inputMode="decimal" value={f.inicial} onChange={set("inicial")} placeholder="0,00" autoComplete="off" /></div>
        <div className="field"><label htmlFor="sm-ap">Investindo por mês (R$)</label><input id="sm-ap" className="input num" inputMode="decimal" value={f.aporte} onChange={set("aporte")} placeholder="0,00" autoComplete="off" /></div>
      </div>
      <div className="fgrid">
        <div className="field"><label htmlFor="sm-tx">Rendimento ao ano (%)</label><input id="sm-tx" className="input num" inputMode="decimal" value={f.taxa} onChange={set("taxa")} placeholder="Ex.: 10" autoComplete="off" /></div>
        <div className="field"><label htmlFor="sm-anos">Por quantos anos</label><input id="sm-anos" className="input num" inputMode="decimal" value={f.anos} onChange={set("anos")} autoComplete="off" /></div>
      </div>
      <div className="field"><label htmlFor="sm-alvo">Quero chegar a (R$) · opcional</label><input id="sm-alvo" className="input num" inputMode="decimal" value={f.alvo} onChange={set("alvo")} placeholder="0,00" autoComplete="off" /></div>
      {p ? (
        <>
          <div className="iv-facts" style={{ marginTop: 0 }}>
            <div className="iv-fact"><span>Em {tempo(meses)} você teria</span><b>{reais(p.saldoCent)}</b></div>
            <div className="iv-fact"><span>Do seu bolso</span><b>{reais(ini + p.aportadoCent)}</b></div>
            <div className="iv-fact pos"><span>De rendimento</span><b>{reais(p.rendimentoCent)}</b></div>
          </div>
          {ate !== undefined && (
            <div className={`iv-nota ${ate == null ? "atencao" : "ok"}`}>
              {ate == null ? `Com esses números, não dá para chegar a ${reais(alvo)} (levaria mais de 100 anos).` : ate === 0 ? `Você já começa com ${reais(alvo)} ou mais.` : <>Você chega a <b className="num">{reais(alvo)}</b> em <b>{tempo(ate)}</b> ({monthLabel(somaMes(todayStr().slice(0, 7), ate)).toLowerCase()}).</>}
            </div>
          )}
        </>
      ) : <p className="hint">Preencha um valor inicial ou um valor por mês para ver a simulação.</p>}
    </div>
  );
}

/* ---------- Patrimônio líquido mês a mês ---------- */
function Patrimonio({ historico }) {
  const ev = evolucaoDoPatrimonio(historico, 12);
  if (!ev.length) return null;
  const maior = Math.max(1, ...ev.map((x) => Math.abs(x.liquidoCent)));
  const ultimo = ev[ev.length - 1], primeiro = ev[0];
  const total = ultimo.liquidoCent - primeiro.liquidoCent;
  const curto = (m) => { const [nome, ano] = monthLabel(m).split(" "); return `${nome.slice(0, 3).toLowerCase()}/${ano.slice(2)}`; };
  return (
    <div className="card">
      <div className="card-h" style={{ marginBottom: 6 }}><h2>Patrimônio mês a mês</h2><small>investimentos − dívidas</small></div>
      {ev.length === 1
        ? <p className="hint" style={{ margin: "0 0 10px" }}>O app começou a acompanhar neste mês. A cada mês que passar, uma nova linha aparece aqui.</p>
        : <p style={{ margin: "0 0 10px", color: "var(--ink-2)" }}>Desde {monthLabel(primeiro.mes).toLowerCase()}, seu patrimônio {total >= 0 ? "cresceu" : "caiu"} <b className="num">{reais(Math.abs(total))}</b>.</p>}
      <div className="iv-pat">
        {ev.map((x) => (
          <div className="iv-pat-l" key={x.mes}>
            <span className="m">{curto(x.mes)}</span>
            <span className="b"><i className={x.liquidoCent < 0 ? "neg" : ""} style={{ width: `${Math.max(2, Math.round((Math.abs(x.liquidoCent) * 100) / maior))}%` }} /></span>
            <span className={`v${x.liquidoCent < 0 ? " neg" : ""}`}>{reais(x.liquidoCent)}{x.variacaoCent != null && x.variacaoCent !== 0 && <small className={x.variacaoCent > 0 ? "pos" : "neg"}>{x.variacaoCent > 0 ? "+" : "−"} {reais(Math.abs(x.variacaoCent))}</small>}</span>
          </div>
        ))}
      </div>
      <p className="hint" style={{ marginTop: 10 }}>Em {curto(ultimo.mes)}: {reais(ultimo.investCent)} investidos e {reais(ultimo.dividasCent)} em dívidas. O mês atual acompanha suas alterações; os anteriores ficam como estavam.</p>
    </div>
  );
}

/* ============================================================ */
export function InvestimentosSection({ data, setData, notify, gastoMedio }) {
  const investimentos = data.invest || [];
  const metas = data.goals || [];
  const [tela, setTela] = useState(null); /* null = painel · { tipo: "inv" | "meta", id } (id null = novo) */
  useEffect(() => { try { window.scrollTo(0, 0); } catch (e) { /* ignora */ } }, [tela]);
  const hoje = todayStr();
  const r = resumoCarteira(investimentos);
  const c = compararComDividas(investimentos, data.debts);

  const guardar = (chave, item) => setData((d) => { const l = d[chave] || []; return { ...d, [chave]: l.some((x) => x.id === item.id) ? l.map((x) => (x.id === item.id ? item : x)) : [...l, item] }; });

  if (tela && tela.tipo === "inv") {
    const inv = tela.id ? investimentos.find((i) => i.id === tela.id) : null;
    if (!tela.id || inv) {
      return (
        <div className="stack">
          <style>{icss}</style>
          <FormInvestimento key={tela.id || "novo"} inv={inv} metas={metas} onVoltar={() => setTela(null)}
            onSalvar={(i) => { guardar("invest", i); setTela(null); notify(inv ? "Investimento atualizado." : "Investimento cadastrado."); }}
            onExcluir={(i) => { setData((d) => ({ ...d, invest: (d.invest || []).filter((x) => x.id !== i.id) })); setTela(null); notify("Investimento excluído."); }}
            onMovimentar={(i, delta) => { const ids = { txId: uid(), hoje: todayStr() }; setData((d) => registrarMovimento(d, i.id, delta, ids)); notify(delta > 0 ? "Aporte registrado. Ele aparece no seu mês como investimento." : "Resgate registrado. O valor voltou para o saldo do mês."); }} />
          <Aviso />
        </div>
      );
    }
  }
  if (tela && tela.tipo === "meta") {
    const meta = tela.id ? metas.find((m) => m.id === tela.id) : null;
    if (!tela.id || meta) {
      return (
        <div className="stack">
          <style>{icss}</style>
          <FormMeta key={tela.id || "nova"} meta={meta} investimentos={investimentos} gastoMedio={gastoMedio} onVoltar={() => setTela(null)}
            onSalvar={(m) => { guardar("goals", m); setTela(null); notify(meta ? "Meta atualizada." : "Meta criada."); }}
            onExcluir={(m) => { setData((d) => excluirMeta(d, m.id)); setTela(null); notify("Meta excluída."); }} />
          <Aviso />
        </div>
      );
    }
  }

  return (
    <div className="stack">
      <style>{icss}</style>

      <div className="card">
        <div className="card-h" style={{ marginBottom: 6 }}><h2>Total investido</h2><small>{r.quantidade ? `${r.quantidade} ${r.quantidade === 1 ? "investimento" : "investimentos"}` : ""}</small></div>
        <div className="iv-total num">{reais(r.totalCent)}</div>
        {r.quantidade === 0 ? (
          <p className="hint" style={{ marginTop: 8 }}>Cadastre o que você já tem guardado ou investido para ver o total, o rendimento e a divisão por tipo.</p>
        ) : (
          <>
            <div className="iv-facts">
              <div className="iv-fact"><span>Saiu do seu bolso</span><b>{reais(r.aplicadoCent)}</b></div>
              <div className={`iv-fact ${r.rendimentoCent < 0 ? "neg" : "pos"}`}><span>Rendimento até hoje</span><b>{reais(r.rendimentoCent)}{r.rendimentoPct != null ? ` (${String(r.rendimentoPct).replace(".", ",")}%)` : ""}</b></div>
              {c.totalDividasCent > 0 && <div className={`iv-fact ${c.patrimonioCent < 0 ? "neg" : ""}`}><span>Investimentos menos dívidas</span><b>{reais(c.patrimonioCent)}</b></div>}
            </div>
            <div className="iv-sec">
              <h3>Onde está o dinheiro</h3>
              {r.porTipo.map((t) => (
                <div className="iv-tipo" key={t.tipo}>
                  <span>{tipoInv(t.tipo).emoji} {tipoInv(t.tipo).nome}</span>
                  <div><HBar pct={t.pct} color="#0E9F5A" /></div>
                  <b>{t.pct}%</b>
                </div>
              ))}
            </div>
          </>
        )}
        {c.divida && c.rendimento && (
          <div className="iv-sec">
            <h3>Investimentos e dívidas lado a lado</h3>
            <div className="iv-lado">
              <div className="iv-fact neg"><span>Dívida de juros mais altos ({c.divida.credor})</span><b>{formatarTaxa(c.divida.taxaMes)} ao mês</b></div>
              <div className="iv-fact pos"><span>Rendimento esperado dos investimentos</span><b>{formatarTaxa(c.rendimento.taxaMes)} ao mês</b></div>
            </div>
            <p className="hint" style={{ marginTop: 8 }}>Em um mês, R$ 1.000,00 nessa dívida custam {reais(c.divida.custoPorMilCent)} de juros; R$ 1.000,00 investidos rendem cerca de {reais(c.rendimento.rendePorMilCent)}, pelo rendimento que você informou.</p>
          </div>
        )}
      </div>

      <Patrimonio historico={data.netWorth} />

      <div className="card">
        <div className="card-h"><h2>Minhas metas</h2><button className="btn sm" onClick={() => setTela({ tipo: "meta", id: null })}>+ Nova meta</button></div>
        {metas.length === 0 ? (
          <div className="empty"><b>Nenhuma meta criada</b>Diga quanto quer juntar e o app calcula em quanto tempo você chega lá, ou quanto precisa investir por mês para chegar no prazo que quiser.</div>
        ) : metas.map((m) => {
          const a = analisarMeta(m, investimentos, hoje);
          return (
            <div className="iv-meta" key={m.id}>
              <div className="iv-meta-h"><b>{m.nome}</b><button type="button" className="xbtn" onClick={() => setTela({ tipo: "meta", id: m.id })}>Editar</button></div>
              <div className="iv-prog"><span>{a.pct}% · já tem <b className="num">{reais(a.jaTemCent)}</b></span><span className="num">de {reais(m.alvoCent)}</span></div>
              <HBar pct={a.pct} color="#0E9F5A" />
              {!a.atingida && <p className="hint" style={{ marginTop: 8 }}>Faltam <b className="num">{reais(a.faltaCent)}</b>.</p>}
              <LeituraDaMeta meta={m} a={a} />
            </div>
          );
        })}
      </div>

      <div className="card">
        <div className="card-h"><h2>Meus investimentos</h2><button className="btn sm" onClick={() => setTela({ tipo: "inv", id: null })}>+ Novo</button></div>
        {investimentos.length === 0 ? (
          <div className="empty"><b>Nenhum investimento cadastrado</b>Poupança, CDB, Tesouro, fundos, ações, previdência: tudo o que você tem guardado entra aqui.</div>
        ) : (
          <div className="list">
            {[...investimentos].sort((a, b) => b.valorCent - a.valorCent).map((i) => {
              const meta = metas.find((m) => m.id === i.metaId);
              const rend = i.valorCent - i.aplicadoCent;
              return (
                <button type="button" className="row iv-row" key={i.id} onClick={() => setTela({ tipo: "inv", id: i.id })}>
                  <span className="row-ico" aria-hidden="true">{tipoInv(i.tipo).emoji}</span>
                  <span className="row-main">
                    <b>{i.nome}</b>
                    <span>{[tipoInv(i.tipo).nome, i.taxaAno > 0 ? `${formatarTaxa(i.taxaAno)} ao ano` : "", rend !== 0 ? `${rend > 0 ? "rendeu" : "perdeu"} ${reais(Math.abs(rend))}` : "", meta ? `meta: ${meta.nome}` : ""].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="row-amt num">{reais(i.valorCent)}</span>
                </button>
              );
            })}
          </div>
        )}
        {investimentos.length > 0 && <p className="hint" style={{ marginTop: 12 }}>Toque em um investimento para atualizar o valor ou registrar aporte e resgate.</p>}
      </div>

      <Simulador inicialCent={r.totalCent} />
      <Aviso />
    </div>
  );
}
