/* Saldo Verde · envio diário dos avisos de negociação (roda no GitHub Actions).
   Lê a coleção "avisos" (só datas e tokens de aparelho: nada de credor, valor ou texto)
   e manda um aviso genérico para quem tem lembrete na data de hoje (horário de Brasília).
   Não imprime dados de usuários: só contagens.
   Precisa da variável FIREBASE_SERVICE_ACCOUNT (JSON da conta de serviço). */
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";

const SITE = "https://edinardorlf-netizen.github.io/saldo-verde/";
const conta = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!conta) { console.error("Falta o segredo FIREBASE_SERVICE_ACCOUNT."); process.exit(1); }

initializeApp({ credential: cert(JSON.parse(conta)) });
const db = getFirestore();
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

const docs = (await db.collection("avisos").where("datas", "array-contains", hoje).get()).docs;
let enviados = 0, falhas = 0, removidos = 0;
for (const d of docs) {
  const tokens = (d.get("tokens") || []).filter((t) => typeof t === "string" && t);
  if (!tokens.length) continue;
  const r = await getMessaging().sendEachForMulticast({
    tokens,
    webpush: {
      headers: { TTL: "43200", Urgency: "normal" },
      notification: { title: "Saldo Verde", body: "Você tem uma negociação para retomar hoje.", icon: `${SITE}icons/icon-192.png`, tag: "lembrete-negociacao" },
      fcmOptions: { link: SITE },
    },
  });
  enviados += r.successCount; falhas += r.failureCount;
  const mortos = tokens.filter((_, i) => { const e = r.responses[i].error; return e && /not-registered|invalid-registration-token|invalid-argument/.test(e.code || ""); });
  if (mortos.length) { await d.ref.update({ tokens: FieldValue.arrayRemove(...mortos) }); removidos += mortos.length; }
}
console.log(`Contas com lembrete hoje: ${docs.length} · avisos enviados: ${enviados} · falhas: ${falhas} · aparelhos removidos: ${removidos}`);
