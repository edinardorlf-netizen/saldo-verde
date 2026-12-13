import React, { useState, useEffect } from "react";
import { Icon, ConfirmX, HBar, uid, todayStr, fmtDate, monthLabel } from "../shared.jsx";
import { lerCentavos, lerTaxa, formatarCentavos as reais, centavosParaCampo, formatarTaxa, taxaParaCampo, porTaxa } from "./motor/dinheiro.mjs";
import {
  TIPOS, FORMAS, SITUACOES, tipoDe, formaDe, situacaoDe,
  validarDivida, normalizarDivida, ativa, jurosDoMes, custoMensal, ordenar, dividasDeExemplo,
} from "./motor/dividas.mjs";
import { sugerirDivisao, validarPagamento, historico, totaisPagos, progresso, registrar, desfazer, excluirDividas } from "./motor/pagamentos.mjs";
import { painel, LIMITE_ATENCAO, LIMITE_ALERTA } from "./motor/painel.mjs";
import { Plano, ResumoDoPlano, pcss } from "./Plano.jsx";
import { Simulador, scss } from "./Simulador.jsx";
import { Conferencia, ResumoDaConferencia, ccss } from "./Conferencia.jsx";
import { AvisosNoCelular, Lembretes, SecaoNegociacoes, FormRegistro, FormAcordo, ncss } from "./Negociacoes.jsx";
import { lembretesPendentes, marcarLembrete, aplicarAcordo, datasDeAviso } from "./motor/negociacoes.mjs";

/* ============================================================
   Sair das Dívidas — telas
   Os cálculos ficam em ./motor (funções puras, com testes).
   Os dados ficam junto do controle pessoal (data.debts e data.debtPays).
   ============================================================ */

const dcss = `
textarea{font:inherit;color:inherit}
.dv-total{font-size:30px;font-weight:800;letter-spacing:-.025em;line-height:1.15}
.dv-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:14px}
.dv-fact{background:var(--line-2);border-radius:12px;padding:10px 12px}
.dv-fact span{display:block;font-size:12px;color:var(--muted);font-weight:500}
.dv-fact b{font-size:16px;font-variant-numeric:tabular-nums}
.dv-fact.ruim{background:var(--red-soft)}
.dv-fact.ruim b{color:var(--red)}
.dv-row{width:100%;border:0;background:transparent;text-align:left;cursor:pointer;border-top:1px solid var(--line-2)}
.dv-row:first-child{border-top:0}
.dv-row:hover .row-main b{color:var(--green-ink)}
.dv-row .row-main span{display:block;white-space:normal}
.dv-row.fim{opacity:.6}
.dv-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:5px}
.dv-tag{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;font-weight:600;padding:2px 8px;border-radius:99px;background:var(--line-2);color:var(--ink-2)}
.dv-tag.ok{background:var(--green-soft);color:var(--green-ink)}
.dv-tag.ruim{background:var(--red-soft);color:var(--red)}
.dv-tag.aviso{background:var(--amber-soft);color:var(--amber)}
.dv-tag.outro{background:#E8EEF6;color:#1F3A5F}
.dv-area{height:auto;min-height:84px;padding:10px 12px;resize:vertical;line-height:1.45}
.dv-acts{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.dv-acts .btn{flex:1;min-width:150px}
.dv-chips .chip{min-height:38px}
.dv-calc{background:var(--green-tint);border:1px solid var(--green-soft);border-radius:10px;padding:9px 12px;font-size:13px;color:var(--ink-2)}
.dv-calc b{color:var(--ink)}
.dv-aviso{font-size:12.5px;color:var(--muted);text-align:center;max-width:60ch;margin:4px auto 0;padding:0 8px}
.dv-head{display:flex;align-items:center;gap:10px;margin-bottom:16px}
.dv-head h2{margin:0;font-size:17px;font-weight:700;flex:1}
.dv-back{border:0;background:var(--line-2);width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--ink-2)}
.dv-pg{display:flex;align-items:center;gap:10px;padding:11px 0;border-top:1px solid var(--line-2)}
.dv-pg:first-child{border-top:0}
.dv-pg-main{flex:1;min-width:0}
.dv-pg-main b{display:block;font-variant-numeric:tabular-nums}
.dv-pg-main span{display:block;font-size:12.5px;color:var(--muted)}
.dv-sec{margin-top:18px;padding-top:16px;border-top:1px solid var(--line-2)}
.dv-sec h3{margin:0 0 8px;font-size:13.5px;font-weight:700}
.dv-duo{display:flex;height:12px;border-radius:6px;overflow:hidden;background:var(--line-2)}
.dv-duo i{display:block;height:100%}
.dv-leg{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;font-size:12.5px;color:var(--ink-2)}
.dv-leg span::before{content:"";display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;background:var(--c)}
.dv-nota{border-radius:10px;padding:10px 12px;font-size:13px;margin-top:10px;background:var(--line-2);color:var(--ink-2)}
.dv-nota.ok{background:var(--green-tint);border:1px solid var(--green-soft)}
.dv-nota.atencao{background:var(--amber-soft);border:1px solid #F3DFB5;color:#6B4A12}
.dv-nota.alerta{background:var(--red-soft);border:1px solid #F5C9C9;color:#8A1F1F}
.dv-nota b{color:inherit}
.dv-prog{display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);margin:14px 0 6px}
@media (max-width:560px){.dv-total{font-size:26px}}
`;

const VAZIO = { credor: "", tipo: "pessoa", saldo: "", taxa: "", forma: "so_juros", parcela: "", dia: "", situacao: "em_dia", titular: "eu", titularNome: "", obs: "", inicio: "" };

/* quais mensagens de erro somem quando cada campo do formulário muda */
const CAMPO_ERRO = { saldo: ["saldoCent"], taxa: ["taxaMes"], parcela: ["parcelaCent", "taxaMes"], dia: ["diaVenc"], forma: ["forma", "parcelaCent", "taxaMes", "diaVenc"], situacao: ["situacao", "saldoCent"], titular: ["titularNome"] };

const paraFormulario = (d) => ({
  credor: d.credor, tipo: d.tipo, saldo: centavosParaCampo(d.saldoCent), taxa: taxaParaCampo(d.taxaMes), forma: d.forma,
  parcela: d.parcelaCent ? centavosParaCampo(d.parcelaCent) : "", dia: d.diaVenc ? String(d.diaVenc) : "",
  situacao: d.situacao, titular: d.titular, titularNome: d.titularNome || "", obs: d.obs || "", inicio: d.inicio || "",
});

const doFormulario = (f) => ({
  credor: f.credor, tipo: f.tipo, saldoCent: lerCentavos(f.saldo),
  taxaMes: f.taxa.trim() === "" ? "" : lerTaxa(f.taxa), forma: f.forma,
  parcelaCent: f.parcela.trim() === "" ? 0 : lerCentavos(f.parcela),
  diaVenc: f.dia.trim() === "" ? "" : Number(f.dia),
  situacao: f.situacao, titular: f.titular, titularNome: f.titularNome, obs: f.obs, inicio: f.inicio,
});

function linhaDeDetalhe(d) {
  const partes = [tipoDe(d.tipo).nome];
  if (d.taxaMes > 0) partes.push(`${formatarTaxa(d.taxaMes)} ao mês`);
  if (ativa(d)) {
    const custo = custoMensal(d);
    if (d.forma === "so_juros") partes.push(`só juros: ${reais(custo)}/mês`);
    else if (d.forma === "parcela_fixa") partes.push(`parcela de ${reais(d.parcelaCent)}`);
    else partes.push("sem parcela definida");
    if (d.diaVenc) partes.push(`vence dia ${d.diaVenc}`);
  }
  return partes.join(" · ");
}

function Aviso() {
  return <p className="dv-aviso">O Saldo Verde ajuda você a se organizar e a enxergar suas dívidas. Ele orienta, mas não substitui consultoria financeira ou jurídica.</p>;
}

/* ---------- Formulário ---------- */
function Formulario({ divida, tipoInicial, onSalvar, onExcluir, onVoltar }) {
  const [f, setF] = useState(divida ? paraFormulario(divida) : tipoInicial ? { ...VAZIO, tipo: tipoInicial } : VAZIO);
  const [erros, setErros] = useState({});
  const set = (k) => (e) => { const v = e && e.target ? e.target.value : e; setF((x) => ({ ...x, [k]: v })); setErros((x) => { const y = { ...x }; (CAMPO_ERRO[k] || [k]).forEach((c) => delete y[c]); return y; }); };

  const saldoCent = lerCentavos(f.saldo);
  const taxa = f.taxa.trim() === "" ? 0 : lerTaxa(f.taxa);
  const jurosMes = saldoCent > 0 && taxa > 0 ? porTaxa(saldoCent, taxa) : 0;
  const quitada = f.situacao === "quitada";

  const salvar = (e) => {
    e.preventDefault();
    const bruto = doFormulario(f);
    const er = validarDivida(bruto, todayStr());
    if (Object.keys(er).length) {
      setErros(er);
      const primeiro = document.getElementById(`dv-${Object.keys(er)[0]}`);
      if (primeiro && primeiro.scrollIntoView) primeiro.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    onSalvar(normalizarDivida(bruto, { id: uid(), hoje: todayStr(), anterior: divida ? { ...divida, exemplo: false } : null }));
  };
  const Erro = ({ k }) => (erros[k] ? <p className="err" role="alert">{erros[k]}</p> : null);

  return (
    <form className="card form" onSubmit={salvar} noValidate>
      <div className="dv-head">
        <button type="button" className="dv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
        <h2>{divida ? "Editar dívida" : "Nova dívida"}</h2>
      </div>

      <div className="field" id="dv-credor">
        <label htmlFor="dvf-credor">Para quem você deve?</label>
        <input id="dvf-credor" className="input" value={f.credor} onChange={set("credor")} maxLength={60} placeholder="Nome da pessoa, do banco ou da loja" autoComplete="off" />
        <Erro k="credor" />
      </div>

      <div className="field" id="dv-tipo">
        <span className="flabel">Tipo de credor</span>
        <div className="chips dv-chips">
          {TIPOS.map((t) => <button type="button" key={t.id} className={`chip${f.tipo === t.id ? " on" : ""}`} onClick={() => set("tipo")(t.id)} aria-pressed={f.tipo === t.id}><span>{t.emoji}</span>{t.nome}</button>)}
        </div>
        <Erro k="tipo" />
      </div>

      <div className="fgrid">
        <div className="field" id="dv-saldoCent">
          <label htmlFor="dvf-saldo">Quanto você deve hoje (R$)</label>
          <input id="dvf-saldo" className="input num" inputMode="decimal" value={f.saldo} onChange={set("saldo")} placeholder="0,00" autoComplete="off" />
          <Erro k="saldoCent" />
        </div>
        <div className="field" id="dv-taxaMes">
          <label htmlFor="dvf-taxa">Juros ao mês (%) · opcional</label>
          <input id="dvf-taxa" className="input num" inputMode="decimal" value={f.taxa} onChange={set("taxa")} placeholder="Ex.: 5" autoComplete="off" />
          <Erro k="taxaMes" />
        </div>
      </div>
      {jurosMes > 0 && (
        <div className="dv-calc">
          Com esses juros, a dívida custa <b className="num">{reais(jurosMes)} por mês</b> só de juros
          {f.tipo === "pessoa" ? " (juros simples sobre o que você deve)." : "."}
        </div>
      )}

      <div className="field" id="dv-forma">
        <span className="flabel">Como você paga?</span>
        <div className="chips dv-chips">
          {FORMAS.map((x) => <button type="button" key={x.id} className={`chip${f.forma === x.id ? " on" : ""}`} onClick={() => set("forma")(x.id)} aria-pressed={f.forma === x.id}>{x.nome}</button>)}
        </div>
        <p className="hint">{formaDe(f.forma).dica}</p>
        <Erro k="forma" />
      </div>

      {f.forma !== "sem_parcela" && (
        <div className="fgrid">
          <div className="field" id="dv-parcelaCent">
            <label htmlFor="dvf-parcela">{f.forma === "so_juros" ? "Valor pago por mês (R$) · opcional" : "Valor da parcela (R$)"}</label>
            <input id="dvf-parcela" className="input num" inputMode="decimal" value={f.parcela} onChange={set("parcela")} placeholder={f.forma === "so_juros" && jurosMes > 0 ? centavosParaCampo(jurosMes) : "0,00"} autoComplete="off" />
            {f.forma === "so_juros" && <p className="hint">Em branco, o app usa os juros do mês.</p>}
            <Erro k="parcelaCent" />
          </div>
          <div className="field" id="dv-diaVenc">
            <label htmlFor="dvf-dia">Dia do vencimento</label>
            <input id="dvf-dia" className="input num" inputMode="numeric" value={f.dia} onChange={(e) => set("dia")(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="1 a 31" autoComplete="off" />
            <Erro k="diaVenc" />
          </div>
        </div>
      )}

      <div className="field" id="dv-situacao">
        <span className="flabel">Situação</span>
        <div className="chips dv-chips">
          {SITUACOES.map((s) => <button type="button" key={s.id} className={`chip${f.situacao === s.id ? " on" : ""}`} onClick={() => set("situacao")(s.id)} aria-pressed={f.situacao === s.id}>{s.nome}</button>)}
        </div>
        {quitada && <p className="hint">Ao salvar como quitada, o saldo desta dívida vai para zero.</p>}
        <Erro k="situacao" />
      </div>

      <div className="field">
        <span className="flabel">A dívida está em nome de quem?</span>
        <div className="seg" role="group" aria-label="Em nome de">
          <button type="button" className={f.titular === "eu" ? "on" : ""} onClick={() => set("titular")("eu")} aria-pressed={f.titular === "eu"}>No meu nome</button>
          <button type="button" className={f.titular === "outro" ? "on" : ""} onClick={() => set("titular")("outro")} aria-pressed={f.titular === "outro"}>De outra pessoa</button>
        </div>
      </div>
      {f.titular === "outro" && (
        <div className="field" id="dv-titularNome">
          <label htmlFor="dvf-titular">Nome de quem emprestou o nome</label>
          <input id="dvf-titular" className="input" value={f.titularNome} onChange={set("titularNome")} maxLength={60} autoComplete="off" />
          <Erro k="titularNome" />
        </div>
      )}

      <div className="fgrid">
        <div className="field" id="dv-inicio">
          <label htmlFor="dvf-inicio">Quando começou · opcional</label>
          <input id="dvf-inicio" type="date" className="input" value={f.inicio} max={todayStr()} onChange={set("inicio")} />
          <Erro k="inicio" />
        </div>
      </div>

      <div className="field">
        <label htmlFor="dvf-obs">Observações · opcional</label>
        <textarea id="dvf-obs" className="input dv-area" value={f.obs} onChange={set("obs")} maxLength={500} placeholder="O que foi combinado, contato, número do contrato…" />
      </div>

      <div className="dv-acts">
        <button type="submit" className="btn">{divida ? "Salvar alterações" : "Salvar dívida"}</button>
        {divida && <ConfirmX label="Excluir dívida" confirmLabel="Confirmar exclusão" onConfirm={() => onExcluir(divida)} />}
      </div>
    </form>
  );
}

/* ---------- Registrar pagamento ---------- */
function Pagamento({ divida, onSalvar, onVoltar }) {
  const sugestaoInicial = custoMensal(divida);
  const [valor, setValor] = useState(sugestaoInicial > 0 ? centavosParaCampo(sugestaoInicial) : "");
  const [juros, setJuros] = useState(null); /* null = o app sugere */
  const [data, setData] = useState(todayStr());
  const [erros, setErros] = useState({});

  const valorCent = lerCentavos(valor);
  const temValor = Number.isFinite(valorCent) && valorCent > 0;
  const sug = sugerirDivisao(divida, temValor ? valorCent : 0);
  const jurosCent = juros === null ? sug.jurosCent : (juros.trim() === "" ? 0 : lerCentavos(juros));
  const principalCent = temValor && Number.isFinite(jurosCent) ? valorCent - jurosCent : 0;
  const saldoDepois = divida.saldoCent - principalCent;
  const contaOk = temValor && Number.isFinite(jurosCent) && jurosCent >= 0 && principalCent >= 0 && saldoDepois >= 0;

  const salvar = (e) => {
    e.preventDefault();
    const p = { valorCent, jurosCent, data };
    const er = validarPagamento(divida, p, todayStr());
    if (Object.keys(er).length) return setErros(er);
    onSalvar(p);
  };
  const Erro = ({ k }) => (erros[k] ? <p className="err" role="alert">{erros[k]}</p> : null);

  return (
    <form className="card form" onSubmit={salvar} noValidate>
      <div className="dv-head">
        <button type="button" className="dv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
        <h2>Pagamento para {divida.credor}</h2>
      </div>
      <p className="hint" style={{ marginTop: -8 }}>Você deve hoje <b className="num">{reais(divida.saldoCent)}</b>{jurosDoMes(divida) > 0 ? <> · juros do mês: <b className="num">{reais(jurosDoMes(divida))}</b></> : null}</p>

      <div className="fgrid">
        <div className="field">
          <label htmlFor="pg-valor">Quanto você pagou (R$)</label>
          <input id="pg-valor" className="input num" inputMode="decimal" value={valor} onChange={(e) => { setValor(e.target.value); setErros({}); }} placeholder="0,00" autoComplete="off" autoFocus />
          <Erro k="valorCent" />
        </div>
        <div className="field">
          <label htmlFor="pg-data">Data do pagamento</label>
          <input id="pg-data" type="date" className="input" value={data} max={todayStr()} onChange={(e) => { setData(e.target.value); setErros({}); }} />
          <Erro k="data" />
        </div>
      </div>

      <div className="field">
        <label htmlFor="pg-juros">Quanto disso foi de juros (R$)</label>
        <input id="pg-juros" className="input num" inputMode="decimal" value={juros === null ? (temValor ? centavosParaCampo(sug.jurosCent) : "") : juros} onChange={(e) => { setJuros(e.target.value); setErros({}); }} placeholder="0,00" autoComplete="off" />
        <p className="hint">O app sugere pagar primeiro os juros do mês. Altere se o combinado foi diferente. Só o que não é juros diminui a dívida.</p>
        <Erro k="jurosCent" />
      </div>

      {contaOk && (
        <div className="dv-calc">
          Juros: <b className="num">{reais(jurosCent)}</b> · Abate da dívida: <b className="num">{reais(principalCent)}</b><br />
          {saldoDepois === 0 ? <b>Com este pagamento a dívida fica quitada. 🎉</b> : <>Depois deste pagamento você fica devendo <b className="num">{reais(saldoDepois)}</b>.</>}
          {principalCent === 0 && saldoDepois > 0 && <><br />Este pagamento cobre só juros: o valor da dívida não diminui.</>}
        </div>
      )}

      <button type="submit" className="btn">Registrar pagamento</button>
      <p className="hint">O pagamento também entra como gasto do mês no seu controle.</p>
    </form>
  );
}

/* ---------- Detalhe da dívida: saldo, progresso e histórico ---------- */
function Detalhe({ divida, pagamentos, onPagar, onEditar, onDesfazer, onVoltar }) {
  const hist = historico(pagamentos, divida.id);
  const t = totaisPagos(pagamentos, divida.id);
  const pct = progresso(divida);
  const sit = situacaoDe(divida.situacao);
  return (
    <>
      <div className="card">
        <div className="dv-head">
          <button type="button" className="dv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
          <h2>{tipoDe(divida.tipo).emoji} {divida.credor}</h2>
        </div>
        <div className="dv-total num">{reais(divida.saldoCent)}</div>
        <p className="hint">{linhaDeDetalhe(divida)}</p>
        <span className="dv-tags">
          <i className={`dv-tag ${sit.cor}`} style={{ fontStyle: "normal" }}>{sit.nome}</i>
          {divida.titular === "outro" && <i className="dv-tag outro" style={{ fontStyle: "normal" }}>Em nome de {divida.titularNome}</i>}
        </span>
        <div className="dv-prog"><span>{pct}% do valor já abatido</span><span className="num">de {reais(Math.max(divida.saldoInicialCent || 0, divida.saldoCent))}</span></div>
        <HBar pct={pct} color="#0E9F5A" />
        <div className="dv-facts">
          <div className="dv-fact"><span>Abatido da dívida</span><b>{reais(t.principalCent)}</b></div>
          <div className="dv-fact"><span>Pago só de juros</span><b>{reais(t.jurosCent)}</b></div>
          <div className="dv-fact"><span>Total pago</span><b>{reais(t.totalCent)}</b></div>
        </div>
        <div className="dv-acts" style={{ marginTop: 16 }}>
          {ativa(divida) && <button className="btn" onClick={onPagar}>Registrar pagamento</button>}
          <button className="btn ghost" style={{ height: 44 }} onClick={onEditar}>Editar dívida</button>
        </div>
      </div>

      <div className="card">
        <div className="card-h"><h2>Pagamentos</h2><small>{t.quantidade ? `${t.quantidade} ${t.quantidade === 1 ? "registrado" : "registrados"}` : ""}</small></div>
        {hist.length === 0 ? (
          <div className="empty"><b>Nenhum pagamento registrado</b>Cada pagamento aparece aqui, separando o que foi juros do que abateu a dívida.</div>
        ) : (
          <div>
            {hist.map((p) => (
              <div className="dv-pg" key={p.id}>
                <div className="dv-pg-main">
                  <b>{reais(p.valorCent)}</b>
                  <span>{fmtDate(p.data)} · juros {reais(p.jurosCent)} · abateu {reais(p.principalCent)}</span>
                </div>
                <ConfirmX label="Desfazer" confirmLabel="Desfazer pagamento?" onConfirm={() => onDesfazer(p)} />
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/* ---------- Painel: o retrato das dívidas ---------- */
function listaDeNomes(nomes) {
  const u = [...new Set(nomes)];
  return u.length <= 1 ? u.join("") : `${u.slice(0, -1).join(", ")} e ${u[u.length - 1]}`;
}

function Painel({ p, irParaLancar }) {
  const pago = p.pagos.totalCent;
  const pctJuros = pago > 0 ? Math.round((p.pagos.jurosCent * 100) / pago) : 0;
  const r = p.renda;
  const prev = p.previsao;
  return (
    <div className="card">
      <div className="card-h" style={{ marginBottom: 6 }}><h2>Total das dívidas</h2><small>{p.quantidade} em aberto{p.quitadas ? ` · ${p.quitadas} ${p.quitadas === 1 ? "quitada" : "quitadas"}` : ""}</small></div>
      <div className="dv-total num">{reais(p.totalCent)}</div>
      <div className="dv-facts">
        <div className="dv-fact"><span>Custo por mês</span><b>{reais(p.custoMensalCent)}</b></div>
        <div className="dv-fact"><span>Só de juros por mês</span><b>{reais(p.jurosMesCent)}</b></div>
        {p.atrasadas > 0 && <div className="dv-fact ruim"><span>Atrasadas</span><b>{p.atrasadas}</b></div>}
        {p.emNomeDeOutros > 0 && <div className="dv-fact"><span>Em nome de outras pessoas</span><b>{reais(p.emNomeDeOutrosCent)}</b></div>}
      </div>

      <div className="dv-sec">
        <h3>Peso na sua renda</h3>
        {r.nivel === "sem_renda" ? (
          <div className="dv-nota">Lance suas receitas do mês para o app comparar o custo das dívidas com a sua renda. <button type="button" className="xbtn" onClick={irParaLancar}>Lançar receita</button></div>
        ) : (
          <>
            <div className="dv-prog" style={{ marginTop: 0 }}><span>As dívidas levam <b>{r.pct}%</b> da renda do mês</span><span className="num">renda: {reais(r.rendaCent)}</span></div>
            <HBar pct={Math.min(r.pct, 100)} color={r.nivel === "alerta" ? "#D64545" : r.nivel === "atencao" ? "#D9962B" : "#0E9F5A"} />
            {r.nivel === "alerta" && <div className="dv-nota alerta" role="alert"><b>Alerta:</b> mais da metade da sua renda está indo para as dívidas ({reais(p.custoMensalCent)} por mês). Nesse nível é difícil manter as contas básicas. Vale priorizar uma renegociação.</div>}
            {r.nivel === "atencao" && <div className="dv-nota atencao" role="alert"><b>Atenção:</b> as dívidas passam de {LIMITE_ATENCAO}% da sua renda. Evite assumir novas parcelas e veja o que dá para renegociar.</div>}
            {r.nivel === "ok" && !p.crescendo && <div className="dv-nota ok">O custo mensal das dívidas está dentro de {LIMITE_ATENCAO}% da sua renda.</div>}
            {p.crescendo && <div className="dv-nota atencao" role="alert"><b>Atenção:</b> você paga {reais(p.custoMensalCent)} por mês, mas os juros somam {reais(p.jurosMesCent)}. Do jeito que está, o total das dívidas cresce todo mês.</div>}
            {r.jurosPct > 0 && <p className="hint" style={{ marginTop: 8 }}>Só os juros consomem {r.jurosPct}% da renda ({reais(p.jurosMesCent)} por mês).</p>}
          </>
        )}
      </div>

      <div className="dv-sec">
        <h3>O que você já pagou</h3>
        {pago === 0 ? (
          <p className="hint" style={{ margin: 0 }}>Registre os pagamentos para ver quanto vai para juros e quanto realmente diminui a dívida.</p>
        ) : (
          <>
            <div className="dv-duo" role="img" aria-label={`${100 - pctJuros}% abateu a dívida, ${pctJuros}% foi juros`}>
              <i style={{ width: `${100 - pctJuros}%`, background: "#0E9F5A" }} /><i style={{ width: `${pctJuros}%`, background: "#D9962B" }} />
            </div>
            <div className="dv-leg">
              <span style={{ "--c": "#0E9F5A" }}>Abateu a dívida: <b className="num">{reais(p.pagos.principalCent)}</b></span>
              <span style={{ "--c": "#D9962B" }}>Juros: <b className="num">{reais(p.pagos.jurosCent)}</b> ({pctJuros}%)</span>
            </div>
          </>
        )}
        <div className="dv-prog"><span>{p.progressoPct}% do total já abatido</span><span className="num">{reais(p.abatidoCent)} de {reais(p.inicialCent)}</span></div>
        <HBar pct={p.progressoPct} color="#0E9F5A" />
      </div>

      <div className="dv-sec">
        <h3>Quando você fica livre das dívidas</h3>
        {p.quantidade === 0 ? (
          <div className="dv-nota ok">Você não tem dívidas em aberto. 🎉</div>
        ) : prev.mes ? (
          <div className="dv-nota ok">Pagando o combinado todo mês, a última dívida termina em <b>{monthLabel(prev.mes).toLowerCase()}</b> ({prev.meses} {prev.meses === 1 ? "mês" : "meses"}){prev.jurosCent > 0 ? <>, com mais <b className="num">{reais(prev.jurosCent)}</b> de juros até lá</> : null}.</div>
        ) : (
          <div className="dv-nota atencao">
            <b>Ainda não dá para estimar uma data.</b>
            {prev.soJuros.length > 0 && <><br />{listaDeNomes(prev.soJuros)}: o valor pago por mês só cobre os juros, então a dívida não diminui.</>}
            {prev.semPlano.length > 0 && <><br />{listaDeNomes(prev.semPlano)}: não há valor mensal combinado.</>}
          </div>
        )}
        <p className="hint" style={{ marginTop: 8 }}>Estimativa com os juros e valores cadastrados hoje. Atrasos, multas e novos acordos mudam essa conta.</p>
      </div>
    </div>
  );
}

/* ---------- Lista ---------- */
function Linha({ d, onAbrir }) {
  const sit = situacaoDe(d.situacao);
  return (
    <button type="button" className={`row dv-row${ativa(d) ? "" : " fim"}`} onClick={() => onAbrir(d)}>
      <span className="row-ico" aria-hidden="true">{tipoDe(d.tipo).emoji}</span>
      <span className="row-main">
        <b>{d.credor}</b>
        <span>{linhaDeDetalhe(d)}</span>
        <span className="dv-tags">
          <i className={`dv-tag ${sit.cor}`} style={{ fontStyle: "normal" }}>{sit.nome}</i>
          {d.titular === "outro" && <i className="dv-tag outro" style={{ fontStyle: "normal" }}>Em nome de {d.titularNome}</i>}
          {d.inicio && <i className="dv-tag" style={{ fontStyle: "normal" }}>desde {fmtDate(d.inicio)}</i>}
        </span>
      </span>
      <span className="row-amt num">{reais(d.saldoCent)}</span>
    </button>
  );
}

export function DividasSection({ data, setData, notify, rendaMes, irParaLancar }) {
  const dividas = data.debts || [];
  const pagamentos = data.debtPays || [];
  const negs = data.debtNegs || [];
  const [origem, setOrigem] = useState(null); /* { tipo } quando a nova dívida vem da conferência */
  const [tela, setTela] = useState(null); /* null = lista · "nova" · { id, modo: "ver" | "editar" | "pagar" } */
  useEffect(() => { try { window.scrollTo(0, 0); } catch (e) { /* ignora */ } }, [tela]);
  const p = painel(dividas, pagamentos, { rendaCent: Math.round((rendaMes || 0) * 100), hoje: todayStr() });
  const lista = ordenar(dividas);
  const temExemplo = dividas.some((d) => d.exemplo);
  const aberta = tela && tela !== "nova" && tela !== "plano" && tela !== "simular" && tela !== "conferir" ? dividas.find((d) => d.id === tela.id) : null;
  const modo = aberta ? tela.modo : null;
  const editando = modo === "editar" ? aberta : null;

  const gravar = (fn) => setData((d) => ({ ...d, debts: fn(d.debts || []) }));
  const salvar = (nova) => {
    gravar((l) => (l.some((x) => x.id === nova.id) ? l.map((x) => (x.id === nova.id ? nova : x)) : [...l, nova]));
    setTela(editando ? { id: nova.id, modo: "ver" } : null);
    notify(editando ? "Dívida atualizada." : "Dívida cadastrada.");
  };
  const excluir = (d) => { setData((x) => excluirDividas(x, [d.id])); setTela(null); notify("Dívida excluída."); };
  const pagar = (p) => {
    const ids = { id: uid(), txId: uid(), hoje: todayStr() };
    const quita = p.valorCent - p.jurosCent >= aberta.saldoCent;
    setData((x) => registrar(x, aberta.id, p, ids));
    setTela({ id: aberta.id, modo: "ver" });
    notify(quita ? "Dívida quitada! 🎉" : "Pagamento registrado.");
  };
  const desfazerPg = (p) => { setData((x) => desfazer(x, p.id)); notify("Pagamento desfeito."); };
  const marcar = (id, feito = true) => { setData((x) => ({ ...x, debtNegs: marcarLembrete(x.debtNegs, id, feito) })); notify(feito ? "Lembrete marcado como feito." : "Lembrete reaberto."); };
  const ver = () => setTela({ id: aberta.id, modo: "ver" });

  if (modo === "negociar" || modo === "acordo") {
    const reg = tela.regId ? negs.find((r) => r.id === tela.regId) : null;
    return (
      <div className="stack">
        <style>{dcss + ncss + ccss}</style>
        {modo === "negociar"
          ? <FormRegistro key={tela.regId || "novo"} divida={aberta} registro={reg} onVoltar={ver}
              onSalvar={(r) => { setData((x) => { const l = x.debtNegs || []; return { ...x, debtNegs: l.some((y) => y.id === r.id) ? l.map((y) => (y.id === r.id ? r : y)) : [...l, r] }; }); ver(); notify(reg ? "Negociação atualizada." : "Negociação registrada."); }}
              onExcluir={(r) => { setData((x) => ({ ...x, debtNegs: (x.debtNegs || []).filter((y) => y.id !== r.id) })); ver(); notify("Negociação excluída."); }} />
          : <FormAcordo key={tela.regId || "acordo"} divida={aberta} registro={reg} onVoltar={ver}
              onSalvar={(a) => { const hoje = todayStr(); setData((x) => ({ ...x, debts: x.debts.map((d) => (d.id === aberta.id ? aplicarAcordo(d, a, { hoje }) : d)), debtNegs: reg ? (x.debtNegs || []).map((y) => (y.id === reg.id ? { ...y, resposta: "aceita" } : y)) : x.debtNegs })); ver(); notify("Acordo salvo. A dívida agora segue as novas condições."); }} />}
        <Aviso />
      </div>
    );
  }

  if (tela === "conferir") {
    return (
      <div className="stack">
        <style>{dcss + ccss}</style>
        <Conferencia estado={data.debtCheck} onMudar={(e) => setData((x) => ({ ...x, debtCheck: e }))} onNovaDivida={(tipo) => { setOrigem({ tipo }); setTela("nova"); }} onVoltar={() => setTela(null)} />
        <Aviso />
      </div>
    );
  }

  if (tela === "simular") {
    return (
      <div className="stack">
        <style>{dcss + scss}</style>
        <Simulador dividas={dividas} cfg={data.debtPlan} onVoltar={() => setTela(null)} onAbrirPlano={() => setTela("plano")} />
        <Aviso />
      </div>
    );
  }

  if (tela === "plano") {
    return (
      <div className="stack">
        <style>{dcss + pcss}</style>
        <Plano dividas={dividas} cfg={data.debtPlan} onMudar={(cfg) => setData((x) => ({ ...x, debtPlan: cfg }))} onVoltar={() => setTela(null)} />
        <Aviso />
      </div>
    );
  }

  if (modo === "ver" || modo === "pagar") {
    return (
      <div className="stack">
        <style>{dcss + ncss + ccss}</style>
        {modo === "pagar"
          ? <Pagamento key={aberta.id} divida={aberta} onSalvar={pagar} onVoltar={() => setTela({ id: aberta.id, modo: "ver" })} />
          : <Detalhe divida={aberta} pagamentos={pagamentos} onPagar={() => setTela({ id: aberta.id, modo: "pagar" })} onEditar={() => setTela({ id: aberta.id, modo: "editar" })} onDesfazer={desfazerPg} onVoltar={() => setTela(null)} />}
        {modo === "ver" && <SecaoNegociacoes divida={aberta} registros={negs} onNovo={() => setTela({ id: aberta.id, modo: "negociar" })} onEditar={(r) => setTela({ id: aberta.id, modo: "negociar", regId: r.id })} onAcordo={(r) => setTela({ id: aberta.id, modo: "acordo", regId: r.id })} onMarcar={marcar} />}
        <Aviso />
      </div>
    );
  }

  if (tela === "nova" || editando) {
    return (
      <div className="stack">
        <style>{dcss + ncss + ccss}</style>
        <Formulario key={editando ? editando.id : "nova"} divida={editando} tipoInicial={!editando && origem ? origem.tipo : null} onSalvar={(d) => { salvar(d); if (!editando && origem) { setOrigem(null); setTela("conferir"); } }} onExcluir={excluir} onVoltar={() => { if (!editando && origem) { setOrigem(null); setTela("conferir"); } else setTela(editando ? { id: editando.id, modo: "ver" } : null); }} />
        <Aviso />
      </div>
    );
  }

  return (
    <div className="stack">
      <style>{dcss + ncss + ccss}</style>

      {temExemplo && (
        <div className="banner" style={{ marginBottom: 0 }}>
          <p>📝 Há <b>dívidas de exemplo</b> na lista (Credor A, Credor B…). Apague quando for cadastrar as suas.</p>
          <div className="btns">
            <button className="btn sm" onClick={() => { setData((x) => excluirDividas(x, (x.debts || []).filter((d) => d.exemplo).map((d) => d.id))); notify("Exemplos apagados."); }}>Apagar exemplos</button>
          </div>
        </div>
      )}

      {dividas.length === 0 ? (
        <div className="card">
          <div className="empty">
            <b>Nenhuma dívida cadastrada</b>
            O primeiro passo para sair das dívidas é colocar todas no papel: bancos, cartões, lojas e também o que você deve a pessoas.
          </div>
          <div className="dv-acts" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => setTela("nova")}>Cadastrar minha primeira dívida</button>
            <button className="btn ghost" style={{ height: 44 }} onClick={() => { gravar(() => dividasDeExemplo(todayStr())); notify("Exemplos carregados."); }}>Ver com exemplos</button>
          </div>
        </div>
      ) : (
        <>
          <Lembretes itens={lembretesPendentes(negs, dividas, todayStr())} onAbrir={(l) => setTela({ id: l.dividaId, modo: "ver" })} onMarcar={(id) => marcar(id)} />

          {(negs.length > 0 || data.pushOn) && <AvisosNoCelular ligado={!!data.pushOn} datas={datasDeAviso(negs, dividas, todayStr())} onLigar={() => setData((x) => ({ ...x, pushOn: true }))} notify={notify} />}

          <Painel p={p} irParaLancar={irParaLancar} />

          {p.quantidade > 0 && <ResumoDoPlano dividas={dividas} cfg={data.debtPlan} onAbrir={() => setTela("plano")} onSimular={() => setTela("simular")} />}

          <div className="card">
            <div className="card-h">
              <h2>Suas dívidas</h2>
              <button className="btn sm" onClick={() => setTela("nova")}>+ Nova dívida</button>
            </div>
            <div className="list">
              {lista.map((d) => <Linha key={d.id} d={d} onAbrir={(x) => setTela({ id: x.id, modo: "ver" })} />)}
            </div>
            <p className="hint" style={{ marginTop: 12 }}>Toque em uma dívida para registrar um pagamento, ver o histórico ou alterar os dados.</p>
          </div>
        </>
      )}

      <ResumoDaConferencia estado={data.debtCheck} onAbrir={() => setTela("conferir")} />

      <Aviso />
    </div>
  );
}
