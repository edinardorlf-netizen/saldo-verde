/* =====================================================================
   Investimentos e metas (regras, sem tela)

   Um investimento:
     id, nome, tipo, valorCent (quanto vale hoje), aplicadoCent (quanto saiu do bolso),
     taxaAno (rendimento esperado ao ano, opcional), metaId (meta a que pertence, opcional), criadoEm
   Uma meta:
     id, nome, alvoCent, guardadoCent (o que já existe fora dos investimentos cadastrados),
     aporteMesCent (quanto pretende investir por mês), taxaAno (rendimento esperado ao ano),
     prazo (AAAA-MM, opcional), criadoEm
   Valores em centavos; taxaAno em centésimos de ponto percentual (10,5% = 1050).
   As projeções usam juros compostos mês a mês, arredondando os centavos a cada mês.
   O app só registra e calcula: não recomenda onde investir.
   Funções puras: quem chama informa a data de hoje e o id.
   ===================================================================== */

export const TIPOS_INV = [
  { id: "poupanca", emoji: "🐷", nome: "Poupança" },
  { id: "renda_fixa", emoji: "🏦", nome: "Renda fixa (CDB, LCI, LCA)" },
  { id: "tesouro", emoji: "🏛️", nome: "Tesouro Direto" },
  { id: "fundos", emoji: "📊", nome: "Fundos" },
  { id: "acoes", emoji: "📈", nome: "Ações e FIIs" },
  { id: "previdencia", emoji: "🧓", nome: "Previdência" },
  { id: "cripto", emoji: "🪙", nome: "Cripto" },
  { id: "outro", emoji: "📦", nome: "Outro" },
];
export const tipoInv = (id) => TIPOS_INV.find((t) => t.id === id) || TIPOS_INV[TIPOS_INV.length - 1];

export const MAX_MESES = 1200; /* 100 anos: acima disso a meta é tratada como fora de alcance */

const texto = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const inteiro = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);
const naoNeg = (v) => Math.max(0, inteiro(v) || 0);
const somar = (l) => l.reduce((a, v) => a + (inteiro(v) || 0), 0);
const mesValido = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || "");
const pad = (n) => String(n).padStart(2, "0");
const indice = (mes) => { const [y, m] = mes.split("-").map(Number); return y * 12 + (m - 1); };
export const somaMes = (mes, n) => { const t = indice(mes) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };
export const mesesEntre = (de, ate) => indice(ate) - indice(de);

/** Taxa ao mês (fração) equivalente a uma taxa ao ano em centésimos de ponto percentual. */
export const taxaMesDe = (taxaAno) => (taxaAno > 0 ? Math.pow(1 + taxaAno / 10000, 1 / 12) - 1 : 0);

/* ---------- investimentos ---------- */
export function validarInvestimento(i) {
  const e = {};
  if (!texto(i.nome, 60)) e.nome = "Dê um nome para este investimento.";
  if (!TIPOS_INV.some((t) => t.id === i.tipo)) e.tipo = "Escolha o tipo.";
  const valor = inteiro(i.valorCent);
  if (Number.isNaN(valor) || valor < 0) e.valorCent = "Informe quanto este investimento vale hoje.";
  if (i.aplicadoCent != null && i.aplicadoCent !== "") {
    const ap = inteiro(i.aplicadoCent);
    if (Number.isNaN(ap) || ap < 0) e.aplicadoCent = "Valor aplicado inválido.";
  }
  if (i.taxaAno != null && i.taxaAno !== "") {
    const t = inteiro(i.taxaAno);
    if (Number.isNaN(t) || t < 0) e.taxaAno = "Rendimento inválido.";
    else if (t > 100000) e.taxaAno = "Rendimento acima de 1000% ao ano. Confira o número.";
  }
  return e;
}

export function normalizarInvestimento(i, { id, hoje, anterior } = {}) {
  const valorCent = naoNeg(i.valorCent);
  const informado = i.aplicadoCent != null && i.aplicadoCent !== "" && !Number.isNaN(inteiro(i.aplicadoCent));
  return {
    id: (anterior && anterior.id) || i.id || id,
    nome: texto(i.nome, 60),
    tipo: tipoInv(i.tipo).id,
    valorCent,
    aplicadoCent: informado ? naoNeg(i.aplicadoCent) : valorCent,
    taxaAno: naoNeg(i.taxaAno),
    metaId: i.metaId || null,
    criadoEm: (anterior && anterior.criadoEm) || i.criadoEm || hoje || "",
  };
}

/** Aporte (valor positivo) ou resgate (negativo): muda o valor de hoje e o total aplicado. */
export function movimentar(inv, deltaCent) {
  const d = inteiro(deltaCent) || 0;
  return { ...inv, valorCent: Math.max(0, inv.valorCent + d), aplicadoCent: Math.max(0, inv.aplicadoCent + d) };
}

/** Retrato da carteira: quanto tem, quanto aplicou, quanto rendeu e a divisão por tipo. */
export function resumoCarteira(investimentos) {
  const lista = investimentos || [];
  const totalCent = somar(lista.map((i) => i.valorCent));
  const aplicadoCent = somar(lista.map((i) => i.aplicadoCent));
  const rendimentoCent = totalCent - aplicadoCent;
  const porTipo = TIPOS_INV.map((t) => {
    const valorCent = somar(lista.filter((i) => i.tipo === t.id).map((i) => i.valorCent));
    return { tipo: t.id, valorCent, pct: totalCent > 0 ? Math.round((valorCent * 100) / totalCent) : 0 };
  }).filter((x) => x.valorCent > 0).sort((a, b) => b.valorCent - a.valorCent);
  return {
    quantidade: lista.length, totalCent, aplicadoCent, rendimentoCent,
    rendimentoPct: aplicadoCent > 0 ? Math.round((rendimentoCent * 1000) / aplicadoCent) / 10 : null,
    porTipo,
  };
}

/* ---------- projeções ---------- */
const passo = (saldo, aporte, taxaMes) => saldo + Math.round(saldo * taxaMes) + aporte;

/** Quanto haverá depois de N meses, investindo o aporte todo fim de mês. */
export function projetar(inicialCent, aporteMesCent, taxaAno, meses) {
  const tm = taxaMesDe(taxaAno), aporte = naoNeg(aporteMesCent), n = Math.min(naoNeg(meses), MAX_MESES);
  let saldo = naoNeg(inicialCent);
  for (let k = 0; k < n; k++) saldo = passo(saldo, aporte, tm);
  const aportadoCent = aporte * n;
  return { saldoCent: saldo, aportadoCent, rendimentoCent: saldo - naoNeg(inicialCent) - aportadoCent };
}

/** Em quantos meses chega ao alvo. 0 = já chegou; null = não chega (nem em 100 anos). */
export function mesesParaMeta(inicialCent, aporteMesCent, taxaAno, alvoCent) {
  const tm = taxaMesDe(taxaAno), aporte = naoNeg(aporteMesCent), alvo = naoNeg(alvoCent);
  let saldo = naoNeg(inicialCent);
  if (saldo >= alvo) return 0;
  if (aporte === 0 && Math.round(saldo * tm) <= 0) return null;
  for (let n = 1; n <= MAX_MESES; n++) {
    saldo = passo(saldo, aporte, tm);
    if (saldo >= alvo) return n;
  }
  return null;
}

/** Quanto investir por mês para chegar ao alvo em N meses (o menor valor que chega). */
export function aporteNecessario(inicialCent, alvoCent, meses, taxaAno) {
  const n = inteiro(meses), alvo = naoNeg(alvoCent);
  if (!(n > 0)) return naoNeg(inicialCent) >= alvo ? 0 : null;
  const chega = (a) => projetar(inicialCent, a, taxaAno, n).saldoCent >= alvo;
  if (chega(0)) return 0;
  let lo = 0, hi = alvo; /* com hi = alvo, um único aporte já chega */
  while (hi - lo > 1) { const meio = Math.floor((lo + hi) / 2); if (chega(meio)) hi = meio; else lo = meio; }
  return hi;
}

/* ---------- metas ---------- */
export function validarMeta(m, hoje) {
  const e = {};
  if (!texto(m.nome, 60)) e.nome = "Dê um nome para a meta.";
  const alvo = inteiro(m.alvoCent);
  if (Number.isNaN(alvo) || alvo <= 0) e.alvoCent = "Informe o valor que você quer alcançar.";
  for (const [k, msg] of [["guardadoCent", "Valor já guardado inválido."], ["aporteMesCent", "Valor por mês inválido."]]) {
    if (m[k] != null && m[k] !== "" && (Number.isNaN(inteiro(m[k])) || inteiro(m[k]) < 0)) e[k] = msg;
  }
  if (m.taxaAno != null && m.taxaAno !== "") {
    const t = inteiro(m.taxaAno);
    if (Number.isNaN(t) || t < 0) e.taxaAno = "Rendimento inválido.";
    else if (t > 100000) e.taxaAno = "Rendimento acima de 1000% ao ano. Confira o número.";
  }
  if (m.prazo) {
    if (!mesValido(m.prazo)) e.prazo = "Prazo inválido.";
    else if (hoje && m.prazo <= hoje.slice(0, 7)) e.prazo = "Escolha um mês no futuro.";
  }
  return e;
}

export function normalizarMeta(m, { id, hoje, anterior } = {}) {
  return {
    id: (anterior && anterior.id) || m.id || id,
    nome: texto(m.nome, 60),
    alvoCent: naoNeg(m.alvoCent),
    guardadoCent: naoNeg(m.guardadoCent),
    aporteMesCent: naoNeg(m.aporteMesCent),
    taxaAno: naoNeg(m.taxaAno),
    prazo: mesValido(m.prazo) ? m.prazo : "",
    criadoEm: (anterior && anterior.criadoEm) || m.criadoEm || hoje || "",
  };
}

/** Quanto já existe para a meta: o guardado por fora mais os investimentos ligados a ela. */
export const jaTemParaMeta = (meta, investimentos) =>
  naoNeg(meta.guardadoCent) + somar((investimentos || []).filter((i) => i.metaId === meta.id).map((i) => i.valorCent));

/** Tudo o que a tela mostra sobre uma meta. hoje = AAAA-MM-DD. */
export function analisarMeta(meta, investimentos, hoje) {
  const mesAtual = String(hoje || "").slice(0, 7);
  const jaTemCent = jaTemParaMeta(meta, investimentos);
  const faltaCent = Math.max(0, meta.alvoCent - jaTemCent);
  const pct = meta.alvoCent > 0 ? Math.min(100, Math.floor((jaTemCent * 100) / meta.alvoCent)) : 0;
  const meses = mesesParaMeta(jaTemCent, meta.aporteMesCent, meta.taxaAno, meta.alvoCent);
  const ate = meses != null ? projetar(jaTemCent, meta.aporteMesCent, meta.taxaAno, meses) : null;
  const saida = {
    jaTemCent, faltaCent, pct, atingida: faltaCent === 0,
    meses, mesChegada: meses != null && mesValido(mesAtual) ? somaMes(mesAtual, meses) : null,
    aportarAteLaCent: ate ? ate.aportadoCent : null, rendimentoAteLaCent: ate ? ate.rendimentoCent : null,
    prazo: null,
  };
  if (meta.prazo && mesValido(mesAtual) && meta.prazo > mesAtual) {
    const prazoMeses = mesesEntre(mesAtual, meta.prazo);
    const necessarioCent = aporteNecessario(jaTemCent, meta.alvoCent, prazoMeses, meta.taxaAno);
    saida.prazo = {
      mes: meta.prazo, meses: prazoMeses, aporteNecessarioCent: necessarioCent,
      noPrazo: meses != null && meses <= prazoMeses,
      diferencaCent: necessarioCent - meta.aporteMesCent, /* > 0: falta investir isso a mais por mês */
    };
  }
  return saida;
}

/** Apaga uma meta e solta os investimentos que estavam ligados a ela. */
export function excluirMeta(dados, metaId) {
  return { ...dados, goals: (dados.goals || []).filter((m) => m.id !== metaId), invest: (dados.invest || []).map((i) => (i.metaId === metaId ? { ...i, metaId: null } : i)) };
}

/* ---------- investimentos x dívidas ---------- */
/** Números lado a lado, sem recomendação: patrimônio líquido, a dívida de juros mais altos
    e o rendimento esperado médio dos investimentos (ponderado pelo valor).
    Taxas ao mês em centésimos de ponto percentual; "porMil" = efeito de R$ 1.000,00 em um mês. */
export function compararComDividas(investimentos, dividas) {
  const invs = investimentos || [];
  const abertas = (dividas || []).filter((d) => d.situacao !== "quitada" && d.saldoCent > 0);
  const totalInvCent = somar(invs.map((i) => i.valorCent));
  const totalDividasCent = somar(abertas.map((d) => d.saldoCent));
  const cara = abertas.filter((d) => d.taxaMes > 0).sort((a, b) => b.taxaMes - a.taxaMes)[0] || null;
  const comTaxa = invs.filter((i) => i.taxaAno > 0 && i.valorCent > 0);
  const base = somar(comTaxa.map((i) => i.valorCent));
  const tm = base > 0 ? comTaxa.reduce((s, i) => s + taxaMesDe(i.taxaAno) * i.valorCent, 0) / base : 0;
  return {
    totalInvCent, totalDividasCent, patrimonioCent: totalInvCent - totalDividasCent,
    divida: cara ? { credor: cara.credor, taxaMes: cara.taxaMes, custoPorMilCent: Math.round(cara.taxaMes * 10) } : null,
    rendimento: base > 0 ? { taxaMes: Math.round(tm * 10000), rendePorMilCent: Math.round(tm * 100000) } : null,
  };
}

/* ---------------------------------------------------------------------
   Aportes e resgates no controle do mês
   Cada movimento vira um lançamento do tipo "invest" (não é gasto nem receita):
     aporte  → o dinheiro sai da conta e vai para o investimento
     resgate → o dinheiro volta do investimento para a conta
   O lançamento guarda invId e invMoveCent (positivo = aporte) para poder desfazer.
   --------------------------------------------------------------------- */
export const TIPO_TX_INVEST = "invest";
export const CATEGORIA_INVEST = "investimentos";

/** Registra um aporte (delta > 0) ou resgate (delta < 0) e cria o lançamento do mês.
    O resgate é limitado ao valor que o investimento tem hoje. */
export function registrarMovimento(dados, invId, deltaCent, { txId, hoje } = {}) {
  const inv = (dados.invest || []).find((i) => i.id === invId);
  let d = inteiro(deltaCent) || 0;
  if (!inv || d === 0) return dados;
  if (d < 0) d = -Math.min(-d, inv.valorCent);
  if (d === 0) return dados;
  const tx = {
    id: txId, type: TIPO_TX_INVEST, dir: d > 0 ? "aporte" : "resgate",
    desc: d > 0 ? `Aporte em ${inv.nome}` : `Resgate de ${inv.nome}`,
    amount: Math.abs(d) / 100, cat: CATEGORIA_INVEST, date: hoje, status: "pago", invId, invMoveCent: d,
  };
  return { ...dados, invest: dados.invest.map((i) => (i.id === invId ? movimentar(i, d) : i)), tx: [...(dados.tx || []), tx] };
}

/** Apaga o lançamento de um movimento e devolve o investimento ao que era (se ele ainda existir). */
export function desfazerMovimento(dados, txId) {
  const tx = (dados.tx || []).find((t) => t.id === txId);
  if (!tx || tx.type !== TIPO_TX_INVEST) return dados;
  return {
    ...dados,
    tx: dados.tx.filter((t) => t.id !== txId),
    invest: (dados.invest || []).map((i) => (i.id === tx.invId ? movimentar(i, -(inteiro(tx.invMoveCent) || 0)) : i)),
  };
}

/** Aportes e resgates (em centavos) de uma lista de lançamentos. */
export function movimentosDoMes(lancamentos) {
  const l = (lancamentos || []).filter((t) => t.type === TIPO_TX_INVEST);
  const cent = (t) => Math.abs(inteiro(t.invMoveCent) || Math.round(t.amount * 100));
  const aportesCent = somar(l.filter((t) => t.dir === "aporte").map(cent));
  const resgatesCent = somar(l.filter((t) => t.dir === "resgate").map(cent));
  return { aportesCent, resgatesCent, liquidoCent: aportesCent - resgatesCent };
}

/* ---------------------------------------------------------------------
   Patrimônio líquido mês a mês
   O app guarda um retrato por mês: { id: "AAAA-MM", investCent, dividasCent }.
   O retrato do mês corrente é atualizado sempre que os investimentos ou as
   dívidas mudam; os meses anteriores ficam como estavam no fim de cada mês.
   Dívidas de exemplo e quitadas não entram.
   --------------------------------------------------------------------- */
export function retrato(investimentos, dividas) {
  const investCent = somar((investimentos || []).map((i) => i.valorCent));
  const dividasCent = somar((dividas || []).filter((d) => !d.exemplo && d.situacao !== "quitada").map((d) => d.saldoCent));
  return { investCent, dividasCent };
}

/** Grava o retrato do mês. Devolve a MESMA lista se nada mudou (para não regravar à toa).
    Não cria o primeiro retrato enquanto não houver investimento nem dívida. */
export function registrarRetrato(historico, mes, r) {
  const h = historico || [];
  const atual = h.find((x) => x.id === mes);
  if (atual && atual.investCent === r.investCent && atual.dividasCent === r.dividasCent) return h;
  const zerado = r.investCent === 0 && r.dividasCent === 0;
  if (!atual && h.length === 0 && zerado) return h;
  if (atual && h.length === 1 && zerado) return []; /* só havia este mês e ele zerou: nada a acompanhar */
  const novo = { id: mes, investCent: r.investCent, dividasCent: r.dividasCent };
  return atual ? h.map((x) => (x.id === mes ? novo : x)) : [...h, novo];
}

/** Os últimos `n` retratos em ordem, com o patrimônio líquido e a variação sobre o mês anterior registrado. */
export function evolucaoDoPatrimonio(historico, n = 12) {
  const l = [...(historico || [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((x) => ({ mes: x.id, investCent: x.investCent, dividasCent: x.dividasCent, liquidoCent: x.investCent - x.dividasCent }));
  return l.map((x, i) => ({ ...x, variacaoCent: i === 0 ? null : x.liquidoCent - l[i - 1].liquidoCent })).slice(-n);
}
