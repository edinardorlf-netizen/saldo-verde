import React, { useState } from "react";
import { Icon, todayStr, monthLabel } from "../shared.jsx";
import { lerCentavos, formatarCentavos as reais, centavosParaCampo, formatarTaxa } from "./motor/dinheiro.mjs";
import { ativa, custoMensal } from "./motor/dividas.mjs";
import { ESTRATEGIAS, ordemDePrioridade, simularPlano, compararPlanos } from "./motor/plano.mjs";
import { somar } from "./motor/dinheiro.mjs";

/* ============================================================
   Sair das Dívidas — plano de pagamento
   As contas ficam em ./motor/plano.mjs. As escolhas da pessoa
   (valor por mês, estratégia, ordem) ficam em data.debtPlan.
   ============================================================ */

export const pcss = `
.pl-ordem{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line-2)}
.pl-ordem:first-child{border-top:0}
.pl-ordem .n{flex:none;width:24px;height:24px;border-radius:50%;background:var(--green-soft);color:var(--green-ink);font-size:12px;font-weight:700;display:grid;place-items:center}
.pl-ordem .t{flex:1;min-width:0}
.pl-ordem .t b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pl-ordem .t span{display:block;font-size:12.5px;color:var(--muted)}
.pl-mv{border:1px solid var(--line);background:var(--surface);width:34px;height:34px;border-radius:9px;display:grid;place-items:center;color:var(--ink-2)}
.pl-mv:disabled{opacity:.35}
.pl-mv.up svg{transform:rotate(90deg)}
.pl-mv.dn svg{transform:rotate(-90deg)}
.pl-check{display:flex;gap:10px;align-items:flex-start;font-size:13.5px;color:var(--ink-2)}
.pl-check input{width:20px;height:20px;flex:none;accent-color:var(--green);margin-top:1px}
.pl-tab{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}
.pl-tab th{text-align:right;font-weight:600;color:var(--muted);padding:6px 4px;border-bottom:1px solid var(--line)}
.pl-tab td{text-align:right;padding:7px 4px;border-bottom:1px solid var(--line-2);vertical-align:top}
.pl-tab th:first-child,.pl-tab td:first-child{text-align:left}
.pl-tab .q{display:block;color:var(--green-ink);font-weight:600;font-size:11.5px}
.pl-scroll{overflow-x:auto}
.pl-cmp{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pl-cmp .dv-fact b{font-size:14.5px}
.pl-cmp .dv-fact small{display:block;font-size:12px;color:var(--muted);margin-top:2px}
.pl-select{appearance:auto;padding-right:8px}
`;

const PADRAO = { orcamentoCent: 0, estrategia: "avalanche", ordem: [], terceirosPrimeiro: false, outra: "bola_de_neve", outroValorCent: 0 };
const curto = (mes) => { const [nome, ano] = monthLabel(mes).split(" "); return `${nome.slice(0, 3).toLowerCase()}/${ano.slice(2)}`; };
const nomeDe = (id) => (ESTRATEGIAS.find((e) => e.id === id) || ESTRATEGIAS[0]).nome;

function tempo(meses) {
  const a = Math.floor(meses / 12), m = meses % 12;
  const pa = a ? `${a} ${a === 1 ? "ano" : "anos"}` : "", pm = m ? `${m} ${m === 1 ? "mês" : "meses"}` : "";
  return pa && pm ? `${pa} e ${pm}` : pa || pm;
}

function Motivo({ plano, orcamentoCent }) {
  if (plano.motivo === "sem_valor") return <div className="dv-nota">Informe quanto você consegue pagar por mês para ver o plano.</div>;
  if (plano.motivo === "abaixo_do_minimo") return <div className="dv-nota alerta" role="alert"><b>Esse valor não cobre o combinado.</b> As parcelas e os juros que você já paga somam {reais(plano.minimoCent)} por mês; faltam {reais(plano.minimoCent - orcamentoCent)}. Se esse é o seu limite, vale negociar parcelas menores.</div>;
  if (plano.motivo === "nao_termina") return <div className="dv-nota alerta" role="alert"><b>Com esse valor as dívidas não acabam.</b> Os juros do mês consomem quase tudo o que é pago. Tente um valor maior ou veja o que dá para renegociar.</div>;
  return null;
}

/** Resumo curto do plano salvo, para a tela principal das dívidas. */
export function ResumoDoPlano({ dividas, cfg, onAbrir, onSimular }) {
  const c = { ...PADRAO, ...(cfg || {}) };
  const plano = c.orcamentoCent > 0 ? simularPlano(dividas, { ...c, mesInicial: todayStr().slice(0, 7) }) : null;
  return (
    <div className="card">
      <div className="card-h" style={{ marginBottom: 6 }}><h2>Plano de pagamento</h2></div>
      {plano && plano.viavel && plano.totalMeses ? (
        <p style={{ margin: "0 0 12px", color: "var(--ink-2)" }}>Pagando <b className="num">{reais(c.orcamentoCent)}</b> por mês ({nomeDe(c.estrategia).toLowerCase()}), você fica livre das dívidas em <b>{monthLabel(plano.mesFinal).toLowerCase()}</b>, daqui a {tempo(plano.totalMeses)}.</p>
      ) : (
        <p style={{ margin: "0 0 12px", color: "var(--ink-2)" }}>{plano ? "O plano salvo precisa de ajuste com as dívidas de hoje." : "Diga quanto consegue pagar por mês e veja a ordem de pagamento, a data em que tudo acaba e quanto vai de juros."}</p>
      )}
      <div className="dv-acts">
        <button className="btn" onClick={onAbrir}>{plano ? "Ver ou ajustar o plano" : "Montar meu plano"}</button>
        {onSimular && <button className="btn ghost" style={{ height: 44 }} onClick={onSimular}>E se…? Simular mudanças</button>}
      </div>
    </div>
  );
}

export function Plano({ dividas, cfg, onMudar, onVoltar }) {
  const c = { ...PADRAO, ...(cfg || {}) };
  const abertas = dividas.filter(ativa);
  const custoAtual = somar(abertas.map(custoMensal));
  const [valor, setValor] = useState(centavosParaCampo(c.orcamentoCent > 0 ? c.orcamentoCent : custoAtual));
  const [outroValor, setOutroValor] = useState(c.outroValorCent > 0 ? centavosParaCampo(c.outroValorCent) : "");
  const [comparar, setComparar] = useState(false);
  const [todos, setTodos] = useState(false);

  const lido = lerCentavos(valor);
  const orcamentoCent = Number.isFinite(lido) && lido > 0 ? lido : 0;
  const mesInicial = todayStr().slice(0, 7);
  const opcoes = { orcamentoCent, estrategia: c.estrategia, ordem: c.ordem, terceirosPrimeiro: c.terceirosPrimeiro, mesInicial };
  const plano = simularPlano(dividas, opcoes);
  const fila = ordemDePrioridade(dividas, opcoes).map((id) => abertas.find((d) => d.id === id)).filter(Boolean);
  const temTerceiros = abertas.some((d) => d.titular === "outro");
  const mudar = (parte) => onMudar({ ...c, orcamentoCent, ...parte });

  const mover = (i, passo) => {
    const ids = fila.map((d) => d.id);
    const j = i + passo;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    mudar({ estrategia: "manual", ordem: ids });
  };

  const outroLido = lerCentavos(outroValor);
  const outroCent = outroValor.trim() !== "" && Number.isFinite(outroLido) && outroLido > 0 ? outroLido : orcamentoCent;
  const planoB = comparar ? simularPlano(dividas, { ...opcoes, estrategia: c.outra, orcamentoCent: outroCent }) : null;
  const dif = compararPlanos(plano, planoB);
  const quando = (id) => { const q = plano.quitacoes.find((x) => x.id === id); return q ? `quitada em ${monthLabel(q.mes).toLowerCase()}` : ""; };
  const linhas = todos ? plano.meses : plano.meses.slice(0, 12);

  return (
    <>
      <div className="card form">
        <div className="dv-head">
          <button type="button" className="dv-back" onClick={onVoltar} aria-label="Voltar"><Icon name="left" size={18} /></button>
          <h2>Plano de pagamento</h2>
        </div>

        <div className="field">
          <label htmlFor="pl-valor">Quanto você consegue pagar por mês, somando todas as dívidas (R$)</label>
          <input id="pl-valor" className="input num" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} onBlur={() => mudar({})} placeholder="0,00" autoComplete="off" />
          <p className="hint">Hoje o combinado soma {reais(plano.minimoCent)} por mês. O que você pagar além disso acelera a quitação.</p>
        </div>

        <div className="field">
          <span className="flabel">Qual dívida atacar primeiro?</span>
          <div className="chips dv-chips">
            {ESTRATEGIAS.map((e) => <button type="button" key={e.id} className={`chip${c.estrategia === e.id ? " on" : ""}`} aria-pressed={c.estrategia === e.id} onClick={() => mudar({ estrategia: e.id, ordem: e.id === "manual" ? fila.map((d) => d.id) : c.ordem })}>{e.nome}</button>)}
          </div>
          <p className="hint">{(ESTRATEGIAS.find((e) => e.id === c.estrategia) || ESTRATEGIAS[0]).dica}</p>
        </div>

        {temTerceiros && (
          <label className="pl-check"><input type="checkbox" checked={c.terceirosPrimeiro} onChange={(e) => mudar({ terceirosPrimeiro: e.target.checked })} />Quitar primeiro as dívidas que estão em nome de outras pessoas, para liberar o nome de quem ajudou.</label>
        )}

        <div className="field" style={{ marginBottom: 0 }}>
          <span className="flabel">Ordem de pagamento</span>
          <div>
            {fila.map((d, i) => (
              <div className="pl-ordem" key={d.id}>
                <span className="n">{i + 1}</span>
                <span className="t"><b>{d.credor}</b><span>{reais(d.saldoCent)}{d.taxaMes > 0 ? ` · ${formatarTaxa(d.taxaMes)} ao mês` : " · sem juros"}{d.titular === "outro" ? ` · em nome de ${d.titularNome}` : ""}{plano.viavel && quando(d.id) ? ` · ${quando(d.id)}` : ""}</span></span>
                <button type="button" className="pl-mv up" aria-label={`Subir ${d.credor}`} disabled={i === 0} onClick={() => mover(i, -1)}><Icon name="left" size={16} /></button>
                <button type="button" className="pl-mv dn" aria-label={`Descer ${d.credor}`} disabled={i === fila.length - 1} onClick={() => mover(i, 1)}><Icon name="left" size={16} /></button>
              </div>
            ))}
          </div>
          <p className="hint" style={{ marginTop: 8 }}>Todas recebem o combinado todo mês. O que sobra vai inteiro para a primeira da lista; quando ela acaba, passa para a próxima. Use as setas para montar a sua ordem.</p>
        </div>
      </div>

      <div className="card">
        <div className="card-h" style={{ marginBottom: 6 }}><h2>Resultado</h2></div>
        {plano.viavel && plano.totalMeses ? (
          <>
            <div className="dv-nota ok" style={{ marginTop: 0 }}>Pagando <b className="num">{reais(orcamentoCent)}</b> por mês, você fica livre das dívidas em <b>{monthLabel(plano.mesFinal).toLowerCase()}</b>, daqui a {tempo(plano.totalMeses)}.</div>
            <div className="dv-facts">
              <div className="dv-fact"><span>Total de juros até o fim</span><b>{reais(plano.jurosCent)}</b></div>
              <div className="dv-fact"><span>Total que você vai pagar</span><b>{reais(plano.pagoCent)}</b></div>
            </div>
          </>
        ) : <Motivo plano={plano} orcamentoCent={orcamentoCent} />}

        {plano.viavel && plano.totalMeses > 0 && (
          <div className="dv-sec">
            <h3>Comparar com outro cenário</h3>
            {!comparar ? (
              <button type="button" className="btn ghost" style={{ height: 42 }} onClick={() => setComparar(true)}>Comparar dois cenários</button>
            ) : (
              <>
                <div className="fgrid">
                  <div className="field"><label htmlFor="pl-outra">Estratégia do cenário B</label>
                    <select id="pl-outra" className="input pl-select" value={c.outra} onChange={(e) => mudar({ outra: e.target.value })}>{ESTRATEGIAS.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</select></div>
                  <div className="field"><label htmlFor="pl-outro-valor">Valor por mês do cenário B (R$)</label>
                    <input id="pl-outro-valor" className="input num" inputMode="decimal" value={outroValor} onChange={(e) => setOutroValor(e.target.value)} onBlur={() => mudar({ outroValorCent: outroCent === orcamentoCent ? 0 : outroCent })} placeholder={centavosParaCampo(orcamentoCent)} autoComplete="off" /></div>
                </div>
                <div className="pl-cmp">
                  <div className="dv-fact"><span>A · {nomeDe(c.estrategia)}</span><b>{tempo(plano.totalMeses)}</b><small>{reais(orcamentoCent)}/mês · juros {reais(plano.jurosCent)}</small></div>
                  <div className="dv-fact"><span>B · {nomeDe(c.outra)}</span>{planoB.viavel && planoB.totalMeses ? <><b>{tempo(planoB.totalMeses)}</b><small>{reais(outroCent)}/mês · juros {reais(planoB.jurosCent)}</small></> : <b>não fecha</b>}</div>
                </div>
                {dif ? (
                  <div className="dv-nota">
                    {dif.meses === 0 ? "Os dois terminam no mesmo mês." : <>O cenário <b>{dif.meses > 0 ? "B" : "A"}</b> termina <b>{tempo(Math.abs(dif.meses))}</b> antes.</>}{" "}
                    {dif.jurosCent === 0 ? "Os juros totais são iguais." : <>O cenário <b>{dif.jurosCent > 0 ? "B" : "A"}</b> paga <b className="num">{reais(Math.abs(dif.jurosCent))}</b> a menos de juros.</>}
                  </div>
                ) : <Motivo plano={planoB} orcamentoCent={outroCent} />}
              </>
            )}
          </div>
        )}
      </div>

      {plano.viavel && plano.totalMeses > 0 && (
        <div className="card">
          <div className="card-h"><h2>Mês a mês</h2><small>{plano.totalMeses} {plano.totalMeses === 1 ? "mês" : "meses"}</small></div>
          <div className="pl-scroll">
            <table className="pl-tab">
              <thead><tr><th>Mês</th><th>Pago</th><th>Juros</th><th>Ainda deve</th></tr></thead>
              <tbody>
                {linhas.map((m) => (
                  <tr key={m.numero}>
                    <td>{curto(m.mes)}{m.quitadas.map((q) => <span className="q" key={q}>✓ {q}</span>)}</td>
                    <td>{reais(m.pagoCent)}</td><td>{reais(m.jurosCent)}</td><td>{reais(m.saldoCent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {plano.meses.length > 12 && <button type="button" className="btn ghost" style={{ height: 42, marginTop: 12, width: "100%" }} onClick={() => setTodos(!todos)}>{todos ? "Mostrar só os 12 primeiros" : `Mostrar os ${plano.meses.length} meses`}</button>}
          <p className="hint" style={{ marginTop: 12 }}>Simulação com os juros e valores cadastrados hoje, pagando sempre em dia. Atrasos, multas e novos acordos mudam essa conta.</p>
        </div>
      )}
    </>
  );
}
