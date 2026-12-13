/* =====================================================================
   Sair das Dívidas · conferência "Esqueci alguma?" (regras, sem tela)

   Uma lista de lugares onde costuma haver dívida esquecida. A pessoa marca
   cada item como "conferi, não tem nada" (nada) ou "achei dívida" (achei).
   O estado fica em { [idDoItem]: "nada" | "achei" }.
   ===================================================================== */

export const ITENS = [
  { id: "registrato", emoji: "🏛️", nome: "Registrato do Banco Central", tipo: "banco",
    como: "Relatório gratuito do Banco Central com todos os empréstimos, financiamentos e cartões no seu CPF. Peça no site do Banco Central, com a conta gov.br." },
  { id: "serasa_spc", emoji: "🔎", nome: "Serasa, SPC e Boa Vista", tipo: "loja",
    como: "Consulte seu CPF de graça nos sites ou apps oficiais. Aparecem contas negativadas de lojas, operadoras, bancos e financeiras." },
  { id: "extratos", emoji: "🧾", nome: "Extratos bancários e faturas", tipo: "banco",
    como: "Olhe os últimos 3 meses de cada conta e cartão. Procure parcelas, débitos automáticos, juros de cheque especial e tarifas de empréstimo." },
  { id: "pix", emoji: "⚡", nome: "Pix enviados e recebidos", tipo: "pessoa",
    como: "No histórico de Pix, procure valores que você recebeu emprestado de alguém ou pagamentos mensais a pessoas: podem ser juros de um empréstimo." },
  { id: "whatsapp", emoji: "💬", nome: "Conversas no WhatsApp", tipo: "pessoa",
    como: "Busque por palavras como \"empresta\", \"te devo\", \"juros\", \"parcela\" e \"quando você paga\". Combinações de boca costumam estar ali." },
  { id: "negocio_fechado", emoji: "🏪", nome: "Dívidas de negócio fechado", tipo: "outro",
    como: "Se você teve empresa ou MEI: fornecedores, aluguel, impostos, empréstimos em nome da empresa com seu aval e verbas de funcionários." },
  { id: "avalista", emoji: "✍️", nome: "Avalista ou fiador", tipo: "banco",
    como: "Você assinou como avalista ou fiador de alguém? Se a pessoa não pagar, a dívida é sua também. Confirme se está em dia." },
  { id: "familia", emoji: "👪", nome: "Empréstimos de família e amigos", tipo: "pessoa",
    como: "Dinheiro emprestado por parentes e amigos, mesmo sem prazo ou sem juros. Inclua também o que outra pessoa pegou no nome dela para você." },
];

export const MARCAS = ["nada", "achei"];

/** Marca um item. Valor fora de MARCAS (ou repetido, na tela) limpa a marca. Ignora item desconhecido. */
export function marcarItem(estado, itemId, marca) {
  const e = { ...(estado || {}) };
  if (!ITENS.some((i) => i.id === itemId)) return e;
  if (MARCAS.includes(marca)) e[itemId] = marca; else delete e[itemId];
  return e;
}

/** Quantos itens já foram conferidos e quantos faltam. */
export function progressoDaConferencia(estado) {
  const e = estado || {};
  const feitos = ITENS.filter((i) => MARCAS.includes(e[i.id])).length;
  const achei = ITENS.filter((i) => e[i.id] === "achei").length;
  return { total: ITENS.length, feitos, faltam: ITENS.length - feitos, achei, pct: Math.round((feitos / ITENS.length) * 100), completo: feitos === ITENS.length };
}
