// Deixa o painel instalável e mostra um aviso quando não há internet.
// Nunca guarda respostas de /api: pedido e preço velhos seriam piores que um erro.
const CACHE = 'na-mesa-2';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/sem-internet.html', '/volta.js', '/icone.svg']))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api')) return;
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/sem-internet.html')));
  else if (u.pathname === '/volta.js') e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request)));
  // Arquivos com código no nome nunca mudam: abrem na hora mesmo com sinal fraco.
  else if (u.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request).then((n) => { if (n.ok) { const c = n.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return n; })));
});
