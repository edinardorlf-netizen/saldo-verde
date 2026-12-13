import React from "react";
import { Icon, HBar } from "../shared.jsx";
import { ITENS, marcarItem, progressoDaConferencia } from "./motor/conferencia.mjs";

/* ============================================================
   Sair das Dívidas — conferência "Esqueci alguma?"
   A lista fica em ./motor/conferencia.mjs. As marcas ficam em data.debtCheck.
   ============================================================ */

export const ccss = `
.cf-item{padding:14px 0;border-top:1px solid var(--line-2)}
.cf-item:first-child{border-top:0;padding-top:0}
.cf-item h3{margin:0;font-size:15px;font-weight:700;display:flex;gap:8px;align-items:center}
.cf-item p{margin:6px 0 10px;font-size:13.5px;color:var(--ink-2);line-height:1.45}
.cf-btns{display:flex;gap:8px;flex-wrap:wrap}
.cf-btns .chip{height:38px}
.cf-add{margin-top:10px}
`;

export function ResumoDaConferencia({ estado, onAbrir }) {
  const p = progressoDaConferencia(estado);
  return (
    <div className="card">
      <div className="card-h" style={{ marginBottom: 6 }}><h2>Esqueci alguma?</h2><small>{p.feitos} de {p.total}</small></div>
      <p style={{ margin: "0 0 10px", color: "var(--ink-2)" }}>{p.completo ? "Você conferiu todos os lugares onde costuma haver dívida esquecida. Refaça de tempos em tempos." : "Confira os lugares onde costuma haver dívida esquecida. O plano só funciona com todas as dívidas na lista."}</p>
      <HBar pct={p.pct} color="var(--green)" />
      <button className="btn ghost" style={{ height: 44, marginTop: 12 }} onClick={onAbrir}>{p.feitos === 0 ? "Começar a conferência" : p.completo ? "Rever a conferência" : "Continuar a conferência"}</button>
    </div>
  );
}

export function Conferencia({ estado, onMudar, onNovaDivida, onVoltar }) {
  const e = estado || {};
  const p = progressoDaConferencia(e);
  const marcar = (id, marca) => onMudar(marcarItem(e, id, e[id] === marca ? null : marca));
  return (
    <div className="card">
      <div className="dv-head">
        <button type="button" className="dv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
        <h2>Esqueci alguma?</h2>
      </div>
      <p className="hint" style={{ marginTop: -8 }}>Passe por cada item com calma. Marque o que já conferiu e cadastre o que encontrar. {p.feitos} de {p.total} conferidos.</p>
      <div style={{ margin: "10px 0 16px" }}><HBar pct={p.pct} color="var(--green)" /></div>
      {ITENS.map((i) => (
        <div className="cf-item" key={i.id}>
          <h3><span aria-hidden="true">{i.emoji}</span>{i.nome}</h3>
          <p>{i.como}</p>
          <div className="cf-btns">
            <button type="button" className={`chip${e[i.id] === "nada" ? " on" : ""}`} aria-pressed={e[i.id] === "nada"} onClick={() => marcar(i.id, "nada")}>Conferi, não tem nada</button>
            <button type="button" className={`chip${e[i.id] === "achei" ? " on" : ""}`} aria-pressed={e[i.id] === "achei"} onClick={() => marcar(i.id, "achei")}>Achei dívida</button>
          </div>
          {e[i.id] === "achei" && <button type="button" className="btn sm cf-add" onClick={() => onNovaDivida(i.tipo)}>+ Cadastrar essa dívida</button>}
        </div>
      ))}
      {p.completo && <div className="dv-nota ok">Conferência completa. {p.achei > 0 ? "Confirme se tudo o que você achou já está na lista de dívidas." : "Nenhuma dívida esquecida encontrada."}</div>}
    </div>
  );
}
