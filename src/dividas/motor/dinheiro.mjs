/* =====================================================================
   Sair das Dívidas · dinheiro em centavos

   Todo valor do módulo é um número inteiro de centavos (R$ 12,34 = 1234).
   Taxas são inteiros em centésimos de ponto percentual (3,5% = 350).
   Nada aqui usa números quebrados para guardar dinheiro, então não há
   erro de arredondamento acumulado. Funções puras, sem tela e sem data.
   ===================================================================== */

/** Lê "1.234,56", "1234.56", "R$ 50" ou 50 e devolve centavos. Inválido → NaN. */
export function lerCentavos(entrada) {
  if (typeof entrada === "number") return Number.isFinite(entrada) ? Math.round(entrada * 100) : NaN;
  let t = String(entrada == null ? "" : entrada).replace(/[^\d.,-]/g, "");
  const negativo = t.startsWith("-");
  t = t.replace(/-/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  if (!/^\d+\.?\d*$|^\.\d+$/.test(t)) return NaN;
  const [inteiro, fracao = ""] = t.split(".");
  /* arredonda na 3ª casa, sem passar por número quebrado */
  const casas = (fracao + "000").slice(0, 3);
  let cent = Number(inteiro || "0") * 100 + Number(casas.slice(0, 2));
  if (Number(casas[2]) >= 5) cent += 1;
  if (!Number.isSafeInteger(cent)) return NaN;
  return negativo ? -cent : cent;
}

/** Lê "3,5", "3.5%" ou 3.5 e devolve a taxa em centésimos de ponto percentual (350). */
export function lerTaxa(entrada) {
  const cent = lerCentavos(typeof entrada === "string" ? entrada.replace("%", "") : entrada);
  return Number.isNaN(cent) || cent < 0 ? NaN : cent;
}

const milhar = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** 123456 → "R$ 1.234,56" */
export function formatarCentavos(cent) {
  const c = Math.round(Number(cent) || 0);
  const abs = Math.abs(c);
  const texto = `R$ ${milhar(Math.floor(abs / 100))},${String(abs % 100).padStart(2, "0")}`;
  return c < 0 ? `-${texto}` : texto;
}

/** 123456 → "1234,56" (para preencher campos de formulário) */
export function centavosParaCampo(cent) {
  if (cent == null || cent === "") return "";
  const c = Math.round(Number(cent) || 0);
  const abs = Math.abs(c);
  return `${c < 0 ? "-" : ""}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/** 350 → "3,5%" · 300 → "3%" · 199 → "1,99%" */
export function formatarTaxa(taxa) {
  const t = Math.round(Number(taxa) || 0);
  const fr = String(t % 100).padStart(2, "0").replace(/0+$/, "");
  return `${Math.floor(t / 100)}${fr ? "," + fr : ""}%`;
}

/** 350 → "3,5" (para preencher campos de formulário) */
export const taxaParaCampo = (taxa) => (taxa ? formatarTaxa(taxa).replace("%", "") : "");

/** Aplica uma taxa a um valor, arredondando o meio centavo para cima.
    porTaxa(100000, 350) = 3500  (3,5% de R$ 1.000,00 = R$ 35,00) */
export function porTaxa(cent, taxa) {
  const bruto = BigInt(Math.round(cent)) * BigInt(Math.round(taxa));
  const negativo = bruto < 0n;
  const abs = negativo ? -bruto : bruto;
  const r = Number((abs + 5000n) / 10000n);
  return negativo ? -r : r;
}

export const somar = (lista) => lista.reduce((a, v) => a + (Math.round(Number(v)) || 0), 0);
