/* Saldo Verde · service worker
   - Arquivos do próprio site: tenta a rede primeiro (pega atualizações) e usa o cache sem internet.
   - Fontes do Google: cache primeiro.
   - Qualquer outra coisa (como o banco de dados dos grupos) passa direto, sem cache. */
const CACHE = "saldo-verde-v13";
const CORE = ["./", "index.html", "app.js", "config.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    /* "no-cache" confere com o servidor a cada vez, para nunca usar uma configuração antiga */
    const fresh = req.mode === "navigate" ? fetch(req.url, { cache: "no-cache" }) : fetch(req, { cache: "no-cache" });
    e.respondWith(
      fresh
        .then((res) => {
          if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === "navigate" ? caches.match("index.html") : undefined))
        )
    );
    return;
  }

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(
      caches.match(req).then((hit) =>
        hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })
      )
    );
  }
});

/* ---------- Avisos (push) ----------
   O aviso chega do Firebase Cloud Messaging já com título e texto genéricos. */
self.addEventListener("push", (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (err) { p = {}; }
  const n = p.notification || {};
  e.waitUntil(self.registration.showNotification(n.title || "Saldo Verde", {
    body: n.body || "Você tem um lembrete no Saldo Verde.",
    icon: n.icon || "icons/icon-192.png", badge: "icons/icon-192.png", tag: n.tag || "saldo-verde",
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      const aberto = cs.find((c) => c.url.startsWith(self.registration.scope));
      return aberto ? aberto.focus() : self.clients.openWindow(self.registration.scope);
    })
  );
});
