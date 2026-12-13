/* =====================================================================
   Saldo Verde · sincronização cifrada dos dados pessoais

   Liga três coisas, sem conhecer nenhuma delas por dentro:
     - o cofre (cifrar/decifrar no aparelho),
     - a nuvem  (um "adaptador" que lê e grava pacotes cifrados),
     - o cache  (cópia cifrada no aparelho, para abrir sem internet).

   Regras:
     - Tudo o que sai daqui para a nuvem ou para o cache está cifrado.
     - Cada parte tem um número de revisão. Gravar exige revisão = anterior + 1;
       se outro aparelho gravou antes, a nuvem recusa, este aparelho busca a
       versão nova, mescla item a item (partes.mjs) e tenta de novo.
     - Sem internet, as mudanças ficam no cache e sobem quando a conexão voltar.

   Nada daqui escreve em log.
   ===================================================================== */
import { cifrar, decifrar } from "./cofre.mjs";
import { dividir, juntar, mesclar, ehParteValida, PARTE_GERAL } from "./partes.mjs";

const PRAZO_MS = 20000;
const NOVA_TENTATIVA_MS = 30000;
const copia = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const texto = (x) => JSON.stringify(x === undefined ? null : x);

function comPrazo(promessa, ms) {
  let t;
  const prazo = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error("prazo"), { prazo: true })), ms); });
  promessa.catch(() => {}); /* se estourar o prazo, a falha tardia não fica sem dono */
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(t));
}

/** nuvem: { listar() → [{nome,v,iv,ct,rev}], ler(nome) → doc|null, gravar(nome, doc) (recusa com {conflito:true}), ouvir?(cb) → parar }
    cache: { ler() → objeto|null, gravar(objeto), apagar() }
    aoMudar(dados): chamado quando chegam mudanças de outro aparelho.
    aoEstado(estado): "salvo" | "salvando" | "pendente" | "erro". */
export function criarSincronia({ uid, chave, nuvem, cache, aoMudar = () => {}, aoEstado = () => {}, prazoMs = PRAZO_MS, novaTentativaMs = NOVA_TENTATIVA_MS }) {
  const local = {}, base = {}, rev = {};      /* por parte */
  const noCache = {};                          /* por parte: { atualTxt, baseTxt, entrada } já cifrados */
  let rodando = null, deNovo = false, parado = false, estado = "salvo", pararDeOuvir = null, timer = null, timerCache = null;

  const nomes = () => Object.keys(local);
  const suja = (n) => texto(local[n]) !== texto(base[n]);
  const mudar = (e) => { if (e !== estado) { estado = e; aoEstado(e); } };
  const dados = () => juntar(local);

  /* ---------- cache cifrado no aparelho ---------- */
  async function salvarCache() {
    const partes = {};
    for (const n of nomes()) {
      const atualTxt = texto(local[n]), baseTxt = base[n] === undefined ? null : texto(base[n]);
      const antes = noCache[n];
      let entrada = antes && antes.entrada;
      if (!antes || antes.atualTxt !== atualTxt || antes.baseTxt !== baseTxt || entrada.rev !== (rev[n] || 0)) {
        entrada = {
          rev: rev[n] || 0,
          atual: await cifrar(chave, local[n], uid, `cache:${n}`),
          base: baseTxt === null ? null : baseTxt === atualTxt ? "igual" : await cifrar(chave, base[n], uid, `cache-base:${n}`),
        };
        noCache[n] = { atualTxt, baseTxt, entrada };
      }
      partes[n] = entrada;
    }
    try { cache.gravar({ v: 1, partes }); } catch (e) { /* armazenamento cheio ou indisponível: segue só com a nuvem */ }
  }

  async function lerCache() {
    let c = null;
    try { c = cache.ler(); } catch (e) { c = null; }
    if (!c || c.v !== 1 || !c.partes) return false;
    try {
      for (const [n, e] of Object.entries(c.partes)) {
        if (!ehParteValida(n)) continue;
        const atual = await decifrar(chave, e.atual, uid, `cache:${n}`);
        local[n] = atual;
        base[n] = e.base === null ? undefined : e.base === "igual" ? copia(atual) : await decifrar(chave, e.base, uid, `cache-base:${n}`);
        rev[n] = e.rev || 0;
      }
    } catch (e) {
      /* cache de outra chave ou corrompido: descarta e segue com a nuvem */
      for (const n of nomes()) { delete local[n]; delete base[n]; delete rev[n]; }
      try { cache.apagar(); } catch (e2) { /* ignora */ }
      return false;
    }
    return nomes().length > 0;
  }

  /* ---------- nuvem → aparelho ---------- */
  async function receber(doc) {
    const n = doc.nome;
    if (!ehParteValida(n) || !(doc.rev > (rev[n] || 0))) return false;
    const daNuvem = await decifrar(chave, doc, uid, n);
    const antes = texto(local[n]);
    local[n] = n in local ? mesclar(base[n], local[n], daNuvem) : daNuvem;
    base[n] = copia(daNuvem);
    rev[n] = doc.rev;
    return texto(local[n]) !== antes;
  }

  async function puxar(n) {
    const doc = await comPrazo(nuvem.ler(n), prazoMs);
    if (!doc) { base[n] = undefined; rev[n] = 0; return; }   /* não existe lá: será criada */
    if (await receber({ ...doc, nome: n })) aoMudar(dados());
  }

  /* ---------- aparelho → nuvem ---------- */
  async function enviar() {
    for (const n of nomes()) {
      if (parado) return false;
      if (!suja(n)) continue;
      const enviado = copia(local[n]);
      const pacote = await cifrar(chave, enviado, uid, n);
      try {
        await comPrazo(nuvem.gravar(n, { ...pacote, rev: (rev[n] || 0) + 1, atualizado_em: new Date().toISOString() }), prazoMs);
        base[n] = enviado;
        rev[n] = (rev[n] || 0) + 1;
      } catch (e) {
        if (e && e.conflito) { await puxar(n); deNovo = true; continue; }
        throw e;
      }
    }
    return true;
  }

  function ciclo() {
    if (parado) return Promise.resolve();
    if (rodando) { deNovo = true; return rodando; }
    clearTimeout(timer);
    rodando = (async () => {
      try {
        let voltas = 0;
        do {
          deNovo = false;
          await salvarCache();
          if (nomes().some(suja)) { mudar("salvando"); await enviar(); }
        } while (deNovo && ++voltas < 20 && !parado);
        await salvarCache();
        mudar(nomes().some(suja) ? "pendente" : "salvo");
      } catch (e) {
        await salvarCache().catch(() => {});
        mudar(e && e.codigo === "pacote_invalido" ? "erro" : "pendente");
        if (!parado && estado === "pendente") timer = setTimeout(ciclo, novaTentativaMs);
      } finally {
        rodando = null;
      }
    })();
    return rodando;
  }

  return {
    /** Carrega os dados. `paraContaNova()` devolve os dados iniciais quando a conta ainda não tem nada na nuvem.
        Devolve { dados, nova, semInternet }. */
    async iniciar(paraContaNova) {
      const tinhaCache = await lerCache();
      let docs = null;
      try { docs = await comPrazo(nuvem.listar(), prazoMs); }
      catch (e) {
        if (!tinhaCache) throw Object.assign(new Error("Sem internet. Conecte-se para carregar seus dados pela primeira vez neste aparelho."), { codigo: "sem_conexao" });
      }
      let nova = false;
      if (docs) {
        for (const d of docs) await receber(d);
        /* partes que este aparelho conhecia e sumiram da nuvem serão recriadas */
        const naNuvem = new Set(docs.map((d) => d.nome));
        for (const n of nomes()) if (!naNuvem.has(n)) { base[n] = undefined; rev[n] = 0; }
        if (!docs.length && !tinhaCache) {
          nova = true;
          Object.assign(local, dividir(paraContaNova ? paraContaNova() : {}));
        }
      }
      if (!(PARTE_GERAL in local)) local[PARTE_GERAL] = {};
      if (nuvem.ouvir) {
        pararDeOuvir = nuvem.ouvir(async (lista) => {
          if (parado) return;
          let mudou = false;
          try { for (const d of lista) if (await receber(d)) mudou = true; } catch (e) { mudar("erro"); return; }
          if (mudou) aoMudar(dados());
          ciclo();
        });
      }
      const pronto = { dados: dados(), nova, semInternet: !docs };
      if (docs) ciclo(); else { mudar("pendente"); timer = setTimeout(ciclo, novaTentativaMs); }
      return pronto;
    },

    /** O app chama a cada mudança. Guarda no cache e envia para a nuvem (com um pequeno atraso para juntar digitações). */
    definir(novosDados, { atrasoMs = 600 } = {}) {
      if (parado) return;
      const partes = dividir(novosDados);
      for (const n of nomes()) if (!(n in partes)) partes[n] = n === PARTE_GERAL ? {} : [];
      let mudou = false;
      for (const [n, v] of Object.entries(partes)) if (texto(v) !== texto(local[n])) { local[n] = copia(v); mudou = true; }
      if (!mudou) return;
      mudar("salvando");
      clearTimeout(timerCache);
      timerCache = setTimeout(ciclo, atrasoMs);
    },

    /** Envia agora o que estiver pendente; resolve quando terminar a tentativa. Devolve true se ficou tudo salvo na nuvem. */
    async descarregar() {
      clearTimeout(timerCache);
      await ciclo();
      if (deNovo || rodando) await ciclo();
      return !nomes().some(suja);
    },

    tentarDeNovo() { return ciclo(); },
    estado: () => estado,
    dados,

    parar() {
      parado = true;
      clearTimeout(timer); clearTimeout(timerCache);
      if (pararDeOuvir) pararDeOuvir();
    },
  };
}
