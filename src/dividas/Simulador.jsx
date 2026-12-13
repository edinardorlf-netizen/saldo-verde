import React, { useState } from "react";
import { Icon, todayStr, monthLabel } from "../shared.jsx";
import { lerCentavos, lerTaxa, formatarCentavos as reais, centavosParaCampo, formatarTaxa } from "./motor/dinheiro.mjs";
import { ativa } from "./motor/dividas.mjs";
import { CENARIOS, validarCenario, simularCenario } from "./motor/simulador.mjs";

/* ============================================================
   Sair das Dívidas — simulador "E se…?"
   As contas ficam em ./motor/simulador.mjs. Nada aqui altera os dados:
   é só uma simulação em cima do plano de pagamento.
   ============================================================ */

export const scss = `
.sm-lado{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:4px}
.sm-col{border-radius:12px;padding:12px;background:var(--line-2)}
.sm-col.novo{background:var(--green-tint);border:1px solid var(--green-soft)}
.sm-col h4{margin:0 0 8px;font-size:12.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}
.sm-col p{margin:0 0 6px;font-size:13px;color:var(--ink-2)}
.sm-col p b{display:block;font-size:15px;color:var(--ink);font-variant-numeric:tabular-nums}
.sm-big{font-size:15px;line-height:1.5}
.sm-select{appearance:auto;padding-right:8px}
`;

function tempo(meses) {
  const a = Math.floor(meses / 12), m = meses % 12;
  const pa = a ? `${a} ${a === 1 ? "ano" : "anos"}` : "", pm = m ? `${m} ${m === 1 ? "mês" : "meses"}` : "";
  return pa && pm ? `${pa} e ${pm}` : pa || pm || "0 meses";
}
const termina = (p) => p.viavel && p.totalMeses > 0;
const quando = (p) => (termina(p) ? `${monthLabel(p.mesFinal).toLowerCase()} (${tempo(p.totalMeses)})` : p.motivo === "sem_dividas" ? "já acabou" : "não acaba");

function Coluna({ titulo, plano, totalCent, orcamentoCent, novo }) {
  return (
    <div className={`sm-col${novo ? " novo" : ""}`}>
      <h4>{titulo}</h4>
      <p>Termina<b>{quando(plano)}</b></p>
      <p>Por mês<b>{reais(orcamentoCent)}</b></p>
      <p>Juros até o fim<b>{termina(plano) || plano.motivo === "sem_dividas" ? reais(plano.jurosCent) : "—"}</b></p>
      <p style={{ margin: 0 }}>Total pago<b>{totalCent != null ? reais(totalCent) : "—"}</b></p>
    </div>
  );
}

function Leitura({ r }) {
  const e = r.economia;
  if (!termina(r.base) && (termina(r.novo) || r.novo.motivo === "sem_dividas")) {
    return <div className="dv-nota ok sm-big">Do jeito que está hoje, as dívidas não acabam. <b>Com essa mudança, elas acabam em {quando(r.novo)}.</b></div>;
  }
  if (!termina(r.novo) && r.novo.motivo !== "sem_dividas") {
    return <div className="dv-nota atencao">Mesmo com essa mudança, as dívidas não acabam com o valor por mês do seu plano. Tente outro cenário ou aumente o valor no plano de pagamento.</div>;
  }
  if (!e) return null;
  const partes = [];
  if (e.meses > 0) partes.push(<>termina <b>{tempo(e.meses)} antes</b></>);
  if (e.meses < 0) partes.push(<>leva <b>{tempo(-e.meses)} a mais</b></>);
  if (e.jurosCent > 0) partes.push(<>paga <b className="num">{reais(e.jurosCent)}</b> a menos de juros</>);
  if (e.jurosCent < 0) partes.push(<>paga <b className="num">{reais(-e.jurosCent)}</b> a mais de juros</>);
  const bom = e.totalCent > 0;
  return (
    <div className={`dv-nota ${bom ? "ok" : "atencao"} sm-big`}>
      {partes.length ? <>Com essa mudança você {partes.map((p, i) => <React.Fragment key={i}>{i ? (i === partes.length - 1 ? " e " : ", ") : ""}{p}</React.Fragment>)}.</> : "Essa mudança não altera o prazo nem os juros."}
      {e.totalCent !== 0 && <><br />No total, {bom ? "economiza" : "gasta a mais"} <b className="num">{reais(Math.abs(e.totalCent))}</b>.</>}
    </div>
  );
}

export function Simulador({ dividas, cfg, onVoltar, onAbrirPlano }) {
  const abertas = dividas.filter(ativa);
  const [tipo, setTipo] = useState("congelar");
  const [f, setF] = useState({ dividaId: abertas[0] ? abertas[0].id : "", valor: "", desconto: "", parcelas: "12", parcela: "", taxa: "", mensal: "", unica: "" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const divida = abertas.find((d) => d.id === f.dividaId);
  const centOuVazio = (s) => (String(s).trim() === "" ? "" : lerCentavos(s));

  /* acordo: aceita o valor do acordo ou o desconto em % */
  const valorAcordo = () => {
    if (f.valor.trim() !== "") return lerCentavos(f.valor);
    const pct = Number(String(f.desconto).replace(",", "."));
    return divida && f.desconto.trim() !== "" && pct >= 0 && pct <= 100 ? Math.round(divida.saldoCent * (1 - pct / 100)) : NaN;
  };
  const cenario = { tipo, dividaId: f.dividaId };
  if (tipo === "acordo_vista" || tipo === "acordo_parcelado") cenario.valorCent = valorAcordo();
  if (tipo === "acordo_parcelado") { cenario.parcelas = Number(f.parcelas); cenario.taxaMes = f.taxa.trim() === "" ? "" : lerTaxa(f.taxa); }
  if (tipo === "alongar") { cenario.parcelaCent = lerCentavos(f.parcela); cenario.taxaMes = f.taxa.trim() === "" ? "" : lerTaxa(f.taxa); }
  if (tipo === "renda_extra") { cenario.mensalCent = centOuVazio(f.mensal) || 0; cenario.unicaCent = centOuVazio(f.unica) || 0; }

  const erros = validarCenario(dividas, cenario);
  const pronto = Object.keys(erros).length === 0;
  const r = pronto ? simularCenario(dividas, cenario, cfg || {}, todayStr().slice(0, 7)) : null;
  const usaPlano = cfg && cfg.orcamentoCent > 0;
  const info = CENARIOS.find((c) => c.id === tipo);
  const precisaDivida = tipo !== "renda_extra";

  return (
    <>
      <div className="card form">
        <div className="dv-head">
          <button type="button" className="dv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
          <h2>E se…?</h2>
        </div>
        <p className="hint" style={{ marginTop: -8 }}>Teste uma mudança e veja quanto tempo e quanto dinheiro ela economiza. Nada é alterado nas suas dívidas.</p>

        <div className="chips dv-chips">
          {CENARIOS.map((c) => <button type="button" key={c.id} className={`chip${tipo === c.id ? " on" : ""}`} aria-pressed={tipo === c.id} onClick={() => setTipo(c.id)}><span>{c.emoji}</span>{c.nome}</button>)}
        </div>
        <p style={{ margin: 0, fontWeight: 600 }}>{info.dica}</p>

        {precisaDivida && (
          <div className="field">
            <label htmlFor="sm-div">Qual dívida?</label>
            <select id="sm-div" className="input sm-select" value={f.dividaId} onChange={set("dividaId")}>
              {tipo === "congelar" && <option value="*">Todas as dívidas</option>}
              {abertas.map((d) => <option key={d.id} value={d.id}>{d.credor} · {reais(d.saldoCent)}{d.taxaMes ? ` · ${formatarTaxa(d.taxaMes)} ao mês` : ""}</option>)}
            </select>
          </div>
        )}

        {(tipo === "acordo_vista" || tipo === "acordo_parcelado") && (
          <div className="fgrid">
            <div className="field">
              <label htmlFor="sm-valor">Valor do acordo (R$)</label>
              <input id="sm-valor" className="input num" inputMode="decimal" value={f.valor} onChange={(e) => setF((x) => ({ ...x, valor: e.target.value, desconto: "" }))} placeholder={divida ? centavosParaCampo(divida.saldoCent) : "0,00"} autoComplete="off" />
              {erros.valorCent && f.valor.trim() !== "" && <p className="err">{erros.valorCent}</p>}
            </div>
            <div className="field">
              <label htmlFor="sm-desc">ou desconto (%)</label>
              <input id="sm-desc" className="input num" inputMode="decimal" value={f.desconto} onChange={(e) => setF((x) => ({ ...x, desconto: e.target.value, valor: "" }))} placeholder="Ex.: 40" autoComplete="off" />
            </div>
          </div>
        )}
        {tipo === "acordo_parcelado" && (
          <div className="fgrid">
            <div className="field">
              <label htmlFor="sm-parc">Em quantas parcelas</label>
              <input id="sm-parc" className="input num" inputMode="numeric" value={f.parcelas} onChange={(e) => setF((x) => ({ ...x, parcelas: e.target.value.replace(/\D/g, "").slice(0, 3) }))} autoComplete="off" />
              {erros.parcelas && <p className="err">{erros.parcelas}</p>}
            </div>
            <div className="field">
              <label htmlFor="sm-taxa">Juros do acordo ao mês (%) · opcional</label>
              <input id="sm-taxa" className="input num" inputMode="decimal" value={f.taxa} onChange={set("taxa")} placeholder="Sem juros" autoComplete="off" />
            </div>
          </div>
        )}
        {tipo === "alongar" && (
          <div className="fgrid">
            <div className="field">
              <label htmlFor="sm-nova">Nova parcela (R$)</label>
              <input id="sm-nova" className="input num" inputMode="decimal" value={f.parcela} onChange={set("parcela")} placeholder={divida && divida.parcelaCent ? centavosParaCampo(divida.parcelaCent) : "0,00"} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="sm-taxa2">Novos juros ao mês (%) · opcional</label>
              <input id="sm-taxa2" className="input num" inputMode="decimal" value={f.taxa} onChange={set("taxa")} placeholder={divida && divida.taxaMes ? formatarTaxa(divida.taxaMes).replace("%", "") : "Iguais aos de hoje"} autoComplete="off" />
            </div>
          </div>
        )}
        {tipo === "renda_extra" && (
          <div className="fgrid">
            <div className="field">
              <label htmlFor="sm-mensal">A mais por mês (R$)</label>
              <input id="sm-mensal" className="input num" inputMode="decimal" value={f.mensal} onChange={set("mensal")} placeholder="0,00" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="sm-unica">Valor único agora (R$)</label>
              <input id="sm-unica" className="input num" inputMode="decimal" value={f.unica} onChange={set("unica")} placeholder="Ex.: 13º, FGTS, venda" autoComplete="off" />
            </div>
          </div>
        )}
      </div>

      {r && (
        <div className="card">
          <div className="card-h" style={{ marginBottom: 10 }}><h2>Resultado</h2></div>
          <Leitura r={r} />
          <div className="sm-lado" style={{ marginTop: 12 }}>
            <Coluna titulo="Hoje" plano={r.base} totalCent={r.totalBaseCent} orcamentoCent={r.orcamentoBaseCent} />
            <Coluna titulo="Com a mudança" plano={r.novo} totalCent={r.totalNovoCent} orcamentoCent={r.orcamentoCent} novo />
          </div>
          {r.descontoCent > 0 && <p className="hint" style={{ marginTop: 10 }}>Desconto do acordo: <b className="num">{reais(r.descontoCent)}</b>.</p>}
          {r.aParteCent > 0 && <p className="hint">{tipo === "acordo_vista" ? `Você precisaria de ${reais(r.aParteCent)} de uma vez para fechar o acordo.` : `O valor único usado foi ${reais(r.aParteCent)}.`} Esse valor já está somado no total pago.</p>}
          {r.minimoDepoisCent !== r.minimoAntesCent && <p className="hint">O combinado por mês {r.minimoDepoisCent < r.minimoAntesCent ? "cai" : "sobe"} de {reais(r.minimoAntesCent)} para {reais(r.minimoDepoisCent)}.</p>}
          {r.orcamentoSubiu && <p className="hint">Para cumprir as novas parcelas, o valor por mês precisa subir para {reais(r.orcamentoCent)}.</p>}
          <p className="hint" style={{ marginTop: 10 }}>
            {usaPlano ? `Base: o seu plano de pagamento (${reais(cfg.orcamentoCent)} por mês).` : "Base: o valor que você paga hoje por mês. Monte um plano de pagamento para simular com outro valor."}{" "}
            <button type="button" className="xbtn" onClick={onAbrirPlano}>{usaPlano ? "Ajustar o plano" : "Montar plano"}</button>
          </p>
        </div>
      )}
      {!r && (precisaDivida ? abertas.length > 0 : true) && <div className="card"><p className="hint" style={{ margin: 0 }}>{tipo === "renda_extra" ? "Informe um valor por mês ou um valor único para ver o resultado." : tipo === "alongar" ? "Informe a nova parcela para ver o resultado." : "Informe o valor do acordo ou o desconto para ver o resultado."}</p></div>}
    </>
  );
}
