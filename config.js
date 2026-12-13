/* Conexão com a nuvem dos grupos compartilhados (Firebase).
   Cole aqui o bloco "firebaseConfig" que aparece no Firebase em
   Configurações do projeto → Seus apps → app da Web.
   Essas informações são públicas por natureza: a segurança dos dados
   vem das regras do banco (firebase/firestore.rules). */
window.SALDO_VERDE_CONFIG = {
  firebase: {
    apiKey: "AIzaSyBPrvHIxAdgwDBFObjze4q23RUPuFRicgo",
    authDomain: "saldo-verde-2c951.firebaseapp.com",
    projectId: "saldo-verde-2c951",
    storageBucket: "saldo-verde-2c951.firebasestorage.app",
    messagingSenderId: "330040410136",
    appId: "1:330040410136:web:5db727359754c6403e036d"
  },
  /* chave pública de push da Web (Firebase → Configurações → Cloud Messaging → Certificados push da Web) */
  vapidKey: "BJX2v0sSlq6fdL9anQLMnwsQRM1Sf3Bo2ukqS51SCs4sWnDGqs_fhrf4kfDcrtwDG9j9cuoERWS1-hIO4psAp74"
};
