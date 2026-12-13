/* =====================================================================
   Sair das Dívidas · negociações (regras, sem tela)

   Um registro de negociação (um contato com o credor):
     id, dividaId, data (AAAA-MM-DD), quem ("eu" | "credor": quem fez a proposta),
     canal, proposta (texto), valorCent e parcelas (opcionais),
     resposta ("aguardando" | "aceita" | "recusada" | "contraproposta"),
     proximaAcao (texto), lembrete (AAAA-MM-DD, opcional), lembreteFeito (bool)
   Um acordo aceito pode virar as novas condições da dívida.
   Funções puras: quem chama informa a data de hoje e o id.
   ===================================================================== */
import { normalizarDivida } from "./dividas.mjs";

export const CANAIS = [
  { id: "whatsapp", nome: "WhatsApp" },
  { id: "telefone", nome: "Telefone" },
  { id: "app", nome: "App ou site" },
  { id: "agencia", nome: "Agência ou loja" },
  { id: "pessoalmente", nome: "Pessoalmente" },
  { id: "email", nome: "E-mail ou carta" },
  { id: "outro", nome: "Outro" },
];
export const RESPOSTAS = [
  { id: "aguardando", nome: "Aguardando resposta", cor: "aviso" },
  { id: "aceita", nome: "Aceita", cor: "ok" },
  { id: "recusada", nome: "Recusada", cor: "ruim" },
  { id: "contraproposta", nome: "Contraproposta", cor: "outro" },
];
export const canalDe = (id) => CANAIS.find((c) => c.id === id) || CANAIS[CANAIS.length - 1];
export const respostaDe = (id) => RESPOSTAS.find((r) => r.id === id) || RESPOSTAS[0];

const texto = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const inteiro = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);
const vazio = (v) => v == null || v === "";
const dataValida = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const [y, m, d] = s.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};
const diasEntre = (a, b) => Math.round((Date.UTC(...b.split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0))) - Date.UTC(...a.split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0)))) / 864e5);

export function validarRegistro(r, hoje) {
  const e = {};
  if (!dataValida(r.data)) e.data = "Informe a data do contato.";
  else if (hoje && r.data > hoje) e.data = "A data do contato não pode ser no futuro.";
  if (!texto(r.proposta, 500)) e.proposta = "Conte o que foi proposto ou conversado.";
  if (!vazio(r.valorCent) && (Number.isNaN(inteiro(r.valorCent)) || inteiro(r.valorCent) <= 0)) e.valorCent = "Valor inválido.";
  if (!vazio(r.parcelas) && (Number.isNaN(inteiro(r.parcelas)) || inteiro(r.parcelas) < 1 || inteiro(r.parcelas) > 240)) e.parcelas = "Parcelas entre 1 e 240.";
  if (!vazio(r.lembrete)) {
    if (!dataValida(r.lembrete)) e.lembrete = "Data do lembrete inválida.";
    else if (dataValida(r.data) && r.lembrete < r.data) e.lembrete = "O lembrete não pode ser antes do contato.";
  }
  return e;
}

export function normalizarRegistro(r, { id, anterior } = {}) {
  const lembrete = dataValida(r.lembrete) ? r.lembrete : "";
  return {
    id: (anterior && anterior.id) || r.id || id,
    dividaId: r.dividaId,
    data: r.data,
    quem: r.quem === "credor" ? "credor" : "eu",
    canal: canalDe(r.canal).id,
    proposta: texto(r.proposta, 500),
    valorCent: vazio(r.valorCent) || !(inteiro(r.valorCent) > 0) ? null : inteiro(r.valorCent),
    parcelas: vazio(r.parcelas) || !(inteiro(r.parcelas) > 0) ? null : inteiro(r.parcelas),
    resposta: respostaDe(r.resposta).id,
    proximaAcao: texto(r.proximaAcao, 200),
    lembrete,
    /* ao editar, o "feito" só continua se a data do lembrete não mudou */
    lembreteFeito: !lembrete ? false : anterior ? anterior.lembrete === lembrete && !!anterior.lembreteFeito : !!r.lembreteFeito,
  };
}

/** Registros de uma dívida, do mais recente para o mais antigo. */
export function historicoNeg(registros, dividaId) {
  return (registros || []).filter((r) => r.dividaId === dividaId)
    .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
}

/** Lembretes não feitos que vencem até `dias` dias a partir de hoje (atrasados incluídos), por data. */
export function lembretesPendentes(registros, dividas, hoje, dias = 7) {
  const existe = new Map((dividas || []).map((d) => [d.id, d]));
  return (registros || [])
    .filter((r) => r.lembrete && !r.lembreteFeito && existe.has(r.dividaId) && diasEntre(hoje, r.lembrete) <= dias)
    .map((r) => {
      const n = diasEntre(hoje, r.lembrete);
      return { ...r, credor: existe.get(r.dividaId).credor, dias: n, quando: n < 0 ? "atrasado" : n === 0 ? "hoje" : "em_breve" };
    })
    .sort((a, b) => (a.lembrete < b.lembrete ? -1 : a.lembrete > b.lembrete ? 1 : 0));
}

/** Marca (ou desmarca) o lembrete de um registro como feito. */
export function marcarLembrete(registros, id, feito = true) {
  return (registros || []).map((r) => (r.id === id ? { ...r, lembreteFeito: !!feito } : r));
}

/** As condições de um acordo como a nova versão da dívida.
    acordo = { valorCent, parcelas, taxaMes?, diaVenc? }. O valor do acordo vira o saldo;
    parcela = valor ÷ parcelas (arredondada para cima); situação "em acordo". */
export function aplicarAcordo(divida, acordo, { hoje } = {}) {
  const valor = inteiro(acordo.valorCent), n = inteiro(acordo.parcelas) || 1;
  const nota = `Acordo em ${hoje ? hoje.split("-").reverse().join("/") : "data não informada"}: ${n === 1 ? "à vista" : `${n} parcelas`}.`;
  return normalizarDivida({
    ...divida,
    saldoCent: valor,
    taxaMes: Math.max(0, inteiro(acordo.taxaMes) || 0),
    forma: n === 1 && !acordo.diaVenc ? "sem_parcela" : "parcela_fixa",
    parcelaCent: Math.ceil(valor / n),
    diaVenc: vazio(acordo.diaVenc) ? divida.diaVenc : inteiro(acordo.diaVenc),
    situacao: "em_acordo",
    obs: [divida.obs, nota].filter(Boolean).join("\n").slice(-500),
  }, { hoje, anterior: divida });
}

export function validarAcordo(divida, a) {
  const e = {};
  const v = inteiro(a.valorCent);
  if (Number.isNaN(v) || v <= 0) e.valorCent = "Informe o valor total do acordo.";
  const n = inteiro(a.parcelas);
  if (Number.isNaN(n) || n < 1 || n > 240) e.parcelas = "Parcelas entre 1 e 240.";
  if (!vazio(a.taxaMes) && (Number.isNaN(inteiro(a.taxaMes)) || inteiro(a.taxaMes) < 0 || inteiro(a.taxaMes) > 10000)) e.taxaMes = "Juros inválidos.";
  if (!vazio(a.diaVenc) && (Number.isNaN(inteiro(a.diaVenc)) || inteiro(a.diaVenc) < 1 || inteiro(a.diaVenc) > 31)) e.diaVenc = "Dia entre 1 e 31.";
  return e;
}

/** Datas (AAAA-MM-DD) em que o celular deve avisar: lembretes não feitos, de hoje em diante,
    de dívidas que ainda existem. Sem repetição, em ordem, no máximo `max`.
    É a ÚNICA informação das negociações que fica legível na nuvem (para o envio do aviso). */
export function datasDeAviso(registros, dividas, hoje, max = 60) {
  const existe = new Set((dividas || []).map((d) => d.id));
  const datas = (registros || [])
    .filter((r) => r.lembrete && !r.lembreteFeito && existe.has(r.dividaId) && r.lembrete >= hoje)
    .map((r) => r.lembrete);
  return [...new Set(datas)].sort().slice(0, max);
}
