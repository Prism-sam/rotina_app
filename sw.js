// Guarda só os arquivos do app. Ao publicar qualquer mudança, aumente a VERSAO.
const VERSAO = 3;
const PREFIXO = 'rotina-pwa-', CACHE = PREFIXO + VERSAO;
const ARQUIVOS = ['./', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/db.js', 'js/regras.js', 'icons/rosa-180.png', 'icons/rosa-192.png', 'icons/rosa-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  // só apaga caches deste app: *.github.io divide a origem entre projetos
  for (const n of await caches.keys()) if (n.startsWith(PREFIXO) && n !== CACHE) await caches.delete(n);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'ativar') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    return await c.match(e.request.mode === 'navigate' ? './' : e.request) ?? fetch(e.request);
  })());
});
