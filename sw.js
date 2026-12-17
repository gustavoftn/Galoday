// Service worker do Galo Day: só recebe e mostra os avisos dos jogos (não guarda cache).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Galo Day", body: e.data?.text() || "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Galo Day", {
    body: d.body || "",
    icon: "/img/icon-192.png",
    badge: "/img/icon-192.png",
    tag: d.tag,          // avisos do mesmo jogo substituem o anterior
    renotify: !!d.tag,   // mas tocam/vibram de novo
    data: { url: d.url || "/" }
  }));
});

// Tocar no aviso abre o site (ou foca a aba que já está aberta)
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "/";
  e.waitUntil((async () => {
    const abas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const aba = abas.find((c) => new URL(c.url).origin === self.location.origin);
    if (aba) return aba.focus();
    return self.clients.openWindow(url);
  })());
});
