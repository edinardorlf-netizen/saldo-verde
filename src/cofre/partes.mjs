/* =====================================================================
   Saldo Verde · como os dados pessoais são divididos e mesclados

   Na nuvem os dados ficam em vários documentos cifrados ("partes"):
     geral      → contas que se repetem, cartões, compras, dívidas, meta…
     lanc-AAAA  → lançamentos de cada ano (para nenhum documento ficar grande)

   Quando dois aparelhos mudam a mesma parte, as mudanças são mescladas
   item a item (cada lançamento, cartão ou dívida tem um id), em vez de
   um aparelho apagar o trabalho do outro.

   Funções puras, sem rede e sem tela.
   ===================================================================== */

export const PARTE_GERAL = "geral";
const PREFIXO_ANO = "lanc-";
const anoDe = (t) => (/^\d{4}/.test(String(t && t.date)) ? String(t.date).slice(0, 4) : "0000");

/** Dados do app → { nomeDaParte: conteúdo }. */
export function dividir(dados) {
  const { tx = [], ...resto } = dados || {};
  const partes = { [PARTE_GERAL]: resto };
  for (const t of tx) {
    const nome = PREFIXO_ANO + anoDe(t);
    (partes[nome] = partes[nome] || []).push(t);
  }
  return partes;
}

/** { nomeDaParte: conteúdo } → dados do app. Lançamentos saem em ordem de ano. */
export function juntar(partes) {
  const dados = { ...((partes && partes[PARTE_GERAL]) || {}) };
  dados.tx = Object.keys(partes || {}).filter((n) => n.startsWith(PREFIXO_ANO)).sort()
    .flatMap((n) => (Array.isArray(partes[n]) ? partes[n] : []));
  return dados;
}

export const ehParteValida = (nome) => nome === PARTE_GERAL || /^lanc-\d{4}$/.test(nome);

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const temIds = (lista) => Array.isArray(lista) && lista.every((x) => x && typeof x === "object" && x.id != null);

/** Mescla listas de itens com id.
    base = última versão que este aparelho sincronizou · local = como está aqui · nuvem = como está lá.
    - o que foi criado ou alterado aqui é mantido;
    - o que foi apagado aqui continua apagado;
    - todo o resto vem da nuvem (inclusive o que outro aparelho criou, alterou ou apagou);
    - se um lado apagou e o outro alterou o mesmo item, a alteração vence (não se perde dado). */
export function mesclarLista(base, local, nuvem) {
  const b = new Map((base || []).map((x) => [x.id, x]));
  const l = new Map((local || []).map((x) => [x.id, x]));
  const n = new Map((nuvem || []).map((x) => [x.id, x]));
  const saida = [];
  for (const [id, daNuvem] of n) {
    const daBase = b.get(id), daqui = l.get(id);
    if (!daqui) {
      if (daBase && igual(daBase, daNuvem)) continue;      // apagado aqui, intocado lá → apagado
      saida.push(daNuvem);                                  // novo lá, ou alterado lá → fica
    } else if (daBase ? !igual(daqui, daBase) : true) {
      saida.push(daqui);                                    // alterado (ou criado) aqui → vale o daqui
    } else {
      saida.push(daNuvem);
    }
  }
  for (const [id, daqui] of l) {
    if (n.has(id)) continue;
    const daBase = b.get(id);
    if (!daBase || !igual(daqui, daBase)) saida.push(daqui); // criado aqui, ou alterado aqui e apagado lá
  }
  return saida;
}

/** Mescla o conteúdo de uma parte (lista de lançamentos ou o objeto "geral"). */
export function mesclar(base, local, nuvem) {
  if (nuvem === undefined || nuvem === null) return local;
  if (local === undefined || local === null) return nuvem;
  if (Array.isArray(local) || Array.isArray(nuvem)) {
    const [b, l, n] = [base, local, nuvem].map((x) => (Array.isArray(x) ? x : []));
    if (temIds(l) && temIds(n) && temIds(b)) return mesclarLista(b, l, n);
    return igual(l, b) ? n : l;
  }
  const saida = {};
  const b = base && typeof base === "object" ? base : {};
  for (const k of new Set([...Object.keys(nuvem), ...Object.keys(local)])) {
    const vb = b[k], vl = local[k], vn = nuvem[k];
    if (Array.isArray(vl) && Array.isArray(vn) && temIds(vl) && temIds(vn) && temIds(vb || [])) saida[k] = mesclarLista(vb || [], vl, vn);
    else if (k in local && !igual(vl, vb)) saida[k] = vl;   // mudou aqui → vale o daqui
    else if (k in nuvem) saida[k] = vn;
    /* existia na base, sumiu da nuvem e não mudou aqui → some */
  }
  return saida;
}
