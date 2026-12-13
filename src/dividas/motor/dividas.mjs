/* =====================================================================
   Sair das Dívidas · cadastro (regras, sem tela)

   Uma dívida:
     id, credor, tipo, saldoCent, saldoInicialCent, taxaMes,
     forma, parcelaCent, diaVenc, situacao, titular, titularNome,
     obs, inicio (AAAA-MM-DD), criadoEm (AAAA-MM-DD), exemplo,
     pulados (meses AAAA-MM em que a parcela não será cobrada)
   Valores em centavos; taxaMes em centésimos de ponto percentual.
   Funções puras: quem chama informa a data de hoje e o id.
   ===================================================================== */
import { porTaxa, somar } from "./dinheiro.mjs";

export const TIPOS = [
  { id: "pessoa", emoji: "🤝", nome: "Pessoa" },
  { id: "banco", emoji: "🏦", nome: "Banco" },
  { id: "cartao", emoji: "💳", nome: "Cartão" },
  { id: "financiamento", emoji: "🏠", nome: "Financiamento" },
  { id: "loja", emoji: "🛍️", nome: "Loja" },
  { id: "outro", emoji: "📄", nome: "Outro" },
];

export const FORMAS = [
  { id: "so_juros", nome: "Só juros", dica: "Paga os juros todo mês e o valor principal continua o mesmo." },
  { id: "parcela_fixa", nome: "Parcela fixa", dica: "Paga o mesmo valor todo mês até acabar." },
  { id: "sem_parcela", nome: "Sem parcela definida", dica: "Paga quando dá, sem valor combinado." },
];

export const SITUACOES = [
  { id: "em_dia", nome: "Em dia", cor: "ok" },
  { id: "juros_em_dia", nome: "Juros em dia", cor: "ok" },
  { id: "atrasada", nome: "Atrasada", cor: "ruim" },
  { id: "em_acordo", nome: "Em acordo", cor: "aviso" },
  { id: "quitada", nome: "Quitada", cor: "fim" },
];

const acha = (lista, id, padrao) => lista.find((x) => x.id === id) || lista.find((x) => x.id === padrao);
export const tipoDe = (id) => acha(TIPOS, id, "outro");
export const formaDe = (id) => acha(FORMAS, id, "sem_parcela");
export const situacaoDe = (id) => acha(SITUACOES, id, "em_dia");

const texto = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const inteiro = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);
const dataValida = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const [y, m, d] = s.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};

/** Confere os dados de uma dívida. Devolve { campo: "mensagem" }; vazio = tudo certo. */
export function validarDivida(d, hoje) {
  const e = {};
  if (!texto(d.credor, 60)) e.credor = "Diga para quem você deve.";
  if (!TIPOS.some((t) => t.id === d.tipo)) e.tipo = "Escolha o tipo de credor.";

  const saldo = inteiro(d.saldoCent);
  if (Number.isNaN(saldo) || saldo < 0) e.saldoCent = "Informe quanto você deve hoje.";
  else if (saldo === 0 && d.situacao !== "quitada") e.saldoCent = "Informe quanto você deve hoje (ou marque como quitada).";

  if (d.taxaMes != null && d.taxaMes !== "") {
    const taxa = inteiro(d.taxaMes);
    if (Number.isNaN(taxa) || taxa < 0) e.taxaMes = "Juros inválidos.";
    else if (taxa > 10000) e.taxaMes = "Juros acima de 100% ao mês. Confira o número.";
  }

  if (!FORMAS.some((f) => f.id === d.forma)) e.forma = "Escolha a forma de pagamento.";
  if (d.forma === "parcela_fixa") {
    const p = inteiro(d.parcelaCent);
    if (Number.isNaN(p) || p <= 0) e.parcelaCent = "Informe o valor da parcela.";
  }
  if (d.forma === "so_juros" && !(inteiro(d.taxaMes) > 0) && !(inteiro(d.parcelaCent) > 0)) {
    e.taxaMes = "Para pagar só os juros, informe os juros ao mês ou o valor pago por mês.";
  }
  if (d.diaVenc != null && d.diaVenc !== "") {
    const dia = inteiro(d.diaVenc);
    if (Number.isNaN(dia) || dia < 1 || dia > 31) e.diaVenc = "Dia do vencimento entre 1 e 31.";
  }

  if (!SITUACOES.some((s) => s.id === d.situacao)) e.situacao = "Escolha a situação.";
  if (d.titular === "outro" && !texto(d.titularNome, 60)) e.titularNome = "Informe o nome de quem está com a dívida no nome.";
  if (d.inicio) {
    if (!dataValida(d.inicio)) e.inicio = "Data de início inválida.";
    else if (hoje && d.inicio > hoje) e.inicio = "A data de início não pode ser no futuro.";
  }
  return e;
}

/** Deixa a dívida no formato guardado: textos limpos, números inteiros, campos que não se aplicam zerados. */
export function normalizarDivida(d, { id, hoje, anterior } = {}) {
  const forma = formaDe(d.forma).id;
  const situacao = situacaoDe(d.situacao).id;
  const saldoCent = situacao === "quitada" ? 0 : Math.max(0, inteiro(d.saldoCent) || 0);
  const taxaMes = Math.max(0, inteiro(d.taxaMes) || 0);
  const parcela = Math.max(0, inteiro(d.parcelaCent) || 0);
  const dia = inteiro(d.diaVenc);
  const titular = d.titular === "outro" ? "outro" : "eu";
  return {
    id: (anterior && anterior.id) || d.id || id,
    credor: texto(d.credor, 60),
    tipo: tipoDe(d.tipo).id,
    saldoCent,
    saldoInicialCent: anterior ? Math.max(anterior.saldoInicialCent || 0, saldoCent) : Math.max(inteiro(d.saldoInicialCent) || 0, saldoCent),
    taxaMes,
    forma,
    parcelaCent: forma === "sem_parcela" ? 0 : parcela,
    diaVenc: forma === "sem_parcela" || Number.isNaN(dia) || dia < 1 || dia > 31 ? null : dia,
    situacao,
    titular,
    titularNome: titular === "outro" ? texto(d.titularNome, 60) : "",
    obs: texto(d.obs, 500),
    inicio: dataValida(d.inicio) ? d.inicio : "",
    criadoEm: (anterior && anterior.criadoEm) || d.criadoEm || hoje || "",
    exemplo: !!((anterior && anterior.exemplo) || d.exemplo),
    pulados: Array.isArray((anterior || d).pulados) ? (anterior || d).pulados.filter((m) => /^\d{4}-\d{2}$/.test(m)) : [],
  };
}

export const ativa = (d) => d.situacao !== "quitada" && d.saldoCent > 0;

/** Juros de um mês sobre o saldo de hoje. */
export const jurosDoMes = (d) => (ativa(d) ? porTaxa(d.saldoCent, d.taxaMes || 0) : 0);

/** Quanto a dívida pede por mês, do jeito que foi combinado.
    Só juros: o valor informado ou, se não houver, os juros do mês.
    Parcela fixa: a parcela (nunca mais que o saldo com os juros do mês).
    Sem parcela definida: zero. */
export function custoMensal(d) {
  if (!ativa(d)) return 0;
  if (d.forma === "so_juros") return d.parcelaCent > 0 ? d.parcelaCent : jurosDoMes(d);
  if (d.forma === "parcela_fixa") return Math.min(d.parcelaCent, d.saldoCent + jurosDoMes(d));
  return 0;
}

/** Números gerais da lista de dívidas. */
export function resumo(dividas) {
  const lista = (dividas || []).filter(ativa);
  const deTerceiros = lista.filter((d) => d.titular === "outro");
  return {
    quantidade: lista.length,
    quitadas: (dividas || []).length - lista.length,
    totalCent: somar(lista.map((d) => d.saldoCent)),
    custoMensalCent: somar(lista.map(custoMensal)),
    jurosMesCent: somar(lista.map(jurosDoMes)),
    atrasadas: lista.filter((d) => d.situacao === "atrasada").length,
    emNomeDeOutros: deTerceiros.length,
    emNomeDeOutrosCent: somar(deTerceiros.map((d) => d.saldoCent)),
  };
}

/** Ordem da lista: atrasadas primeiro, depois as de maior saldo; quitadas no fim. */
export function ordenar(dividas) {
  const peso = (d) => (!ativa(d) ? 2 : d.situacao === "atrasada" ? 0 : 1);
  return [...(dividas || [])].sort((a, b) => peso(a) - peso(b) || b.saldoCent - a.saldoCent || a.credor.localeCompare(b.credor));
}

/** Dívidas de exemplo, sempre com nomes fictícios. */
export function dividasDeExemplo(hoje) {
  const ano = Number(String(hoje || "2026-01-01").slice(0, 4));
  const base = [
    { credor: "Credor A", tipo: "pessoa", saldoCent: 500000, taxaMes: 500, forma: "so_juros", parcelaCent: 0, diaVenc: 10, situacao: "juros_em_dia", titular: "eu", obs: "Exemplo: empréstimo combinado de boca, pagando só os juros.", inicio: `${ano - 1}-03-10` },
    { credor: "Credor B", tipo: "banco", saldoCent: 1280000, taxaMes: 389, forma: "parcela_fixa", parcelaCent: 68000, diaVenc: 5, situacao: "em_dia", titular: "eu", obs: "Exemplo: empréstimo pessoal em parcelas.", inicio: `${ano - 1}-08-05` },
    { credor: "Credor C", tipo: "cartao", saldoCent: 342050, taxaMes: 1250, forma: "sem_parcela", parcelaCent: 0, diaVenc: null, situacao: "atrasada", titular: "outro", titularNome: "Pessoa de exemplo", obs: "Exemplo: cartão no nome de outra pessoa.", inicio: `${ano - 1}-11-15` },
  ];
  return base.map((d, i) => normalizarDivida({ ...d, exemplo: true }, { id: `exemplo-${i + 1}`, hoje }));
}
