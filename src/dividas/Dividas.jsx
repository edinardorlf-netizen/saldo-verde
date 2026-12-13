import React, { useState, useEffect } from "react";
import { Icon, ConfirmX, uid, todayStr, fmtDate } from "../shared.jsx";
import { lerCentavos, lerTaxa, formatarCentavos as reais, centavosParaCampo, formatarTaxa, taxaParaCampo, porTaxa } from "./motor/dinheiro.mjs";
import {
  TIPOS, FORMAS, SITUACOES, tipoDe, formaDe, situacaoDe,
  validarDivida, normalizarDivida, ativa, jurosDoMes, custoMensal, resumo, ordenar, dividasDeExemplo,
} from "./motor/dividas.mjs";

/* ============================================================
   Sair das Dívidas — telas
   Os cálculos ficam em ./motor (funções puras, com testes).
   Os dados ficam só neste aparelho, junto do controle pessoal.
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
function Formulario({ divida, onSalvar, onExcluir, onVoltar }) {
  const [f, setF] = useState(divida ? paraFormulario(divida) : VAZIO);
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

export function DividasSection({ data, setData, notify }) {
  const dividas = data.debts || [];
  const [tela, setTela] = useState(null); /* null = lista · "nova" · id da dívida em edição */
  useEffect(() => { try { window.scrollTo(0, 0); } catch (e) { /* ignora */ } }, [tela]);
  const r = resumo(dividas);
  const lista = ordenar(dividas);
  const temExemplo = dividas.some((d) => d.exemplo);
  const editando = tela && tela !== "nova" ? dividas.find((d) => d.id === tela) : null;

  const gravar = (fn) => setData((d) => ({ ...d, debts: fn(d.debts || []) }));
  const salvar = (nova) => {
    gravar((l) => (l.some((x) => x.id === nova.id) ? l.map((x) => (x.id === nova.id ? nova : x)) : [...l, nova]));
    setTela(null);
    notify(editando ? "Dívida atualizada." : "Dívida cadastrada.");
  };
  const excluir = (d) => { gravar((l) => l.filter((x) => x.id !== d.id)); setTela(null); notify("Dívida excluída."); };

  if (tela === "nova" || editando) {
    return (
      <div className="stack">
        <style>{dcss}</style>
        <Formulario key={tela} divida={editando} onSalvar={salvar} onExcluir={excluir} onVoltar={() => setTela(null)} />
        <Aviso />
      </div>
    );
  }

  return (
    <div className="stack">
      <style>{dcss}</style>

      {temExemplo && (
        <div className="banner" style={{ marginBottom: 0 }}>
          <p>📝 Há <b>dívidas de exemplo</b> na lista (Credor A, Credor B…). Apague quando for cadastrar as suas.</p>
          <div className="btns">
            <button className="btn sm" onClick={() => { gravar((l) => l.filter((x) => !x.exemplo)); notify("Exemplos apagados."); }}>Apagar exemplos</button>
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
          <div className="card">
            <div className="card-h" style={{ marginBottom: 6 }}><h2>Total das dívidas</h2><small>{r.quantidade} em aberto{r.quitadas ? ` · ${r.quitadas} ${r.quitadas === 1 ? "quitada" : "quitadas"}` : ""}</small></div>
            <div className="dv-total num">{reais(r.totalCent)}</div>
            <div className="dv-facts">
              <div className="dv-fact"><span>Custo por mês</span><b>{reais(r.custoMensalCent)}</b></div>
              <div className="dv-fact"><span>Só de juros por mês</span><b>{reais(r.jurosMesCent)}</b></div>
              {r.atrasadas > 0 && <div className="dv-fact ruim"><span>Atrasadas</span><b>{r.atrasadas}</b></div>}
              {r.emNomeDeOutros > 0 && <div className="dv-fact"><span>Em nome de outras pessoas</span><b>{reais(r.emNomeDeOutrosCent)}</b></div>}
            </div>
          </div>

          <div className="card">
            <div className="card-h">
              <h2>Suas dívidas</h2>
              <button className="btn sm" onClick={() => setTela("nova")}>+ Nova dívida</button>
            </div>
            <div className="list">
              {lista.map((d) => <Linha key={d.id} d={d} onAbrir={(x) => setTela(x.id)} />)}
            </div>
            <p className="hint" style={{ marginTop: 12 }}>Toque em uma dívida para ver ou alterar os dados.</p>
          </div>
        </>
      )}

      <Aviso />
    </div>
  );
}
