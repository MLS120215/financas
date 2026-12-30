/* Service worker: deixa o app abrir rápido e sem internet.
   Ao publicar uma versão nova, aumente VERSAO aqui e o ?v= no index.html (os dois com o mesmo número). */
const N = 48, VERSAO = 'financas-v' + N;
const COM_VERSAO = ['./app.js', './casa.js', './desk.js'].map(a => a + '?v=' + N);
const APP = ['./', './index.html', ...COM_VERSAO, './manifest.webmanifest',
  './icons/icon-32.png', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png'];
const EXTERNOS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(APP.map(a => new Request(a, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const guarda = (req, r) => { if (r.ok || r.type === 'opaque') { const cp = r.clone(); caches.open(VERSAO).then(c => c.put(req, cp)); } return r; };
const reserva = req => caches.match(req, {ignoreSearch: true}).then(r => r || caches.match('./index.html'));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Supabase e qualquer outro serviço: sempre direto na rede, nunca em cache
  if (url.origin !== location.origin && !EXTERNOS.includes(url.hostname)) return;
  if (url.origin === location.origin) {
    // app.js?v=46 e parecidos: o que já está no aparelho abre na hora. Versão nova tem outro número, então vem da rede
    if (/[?&]v=\d+/.test(url.search)) {
      e.respondWith(caches.match(req).then(r => r || fetch(req).then(x => guarda(req, x)).catch(() => reserva(req))));
      return;
    }
    // A página: tenta a rede (para pegar versão nova), mas não espera mais de 2 segundos se já houver uma no aparelho
    const rede = fetch(req).then(x => guarda(req, x));
    e.waitUntil(rede.catch(() => {}));
    e.respondWith(new Promise((ok, no) => {
      const t = setTimeout(() => caches.match(req, {ignoreSearch: true}).then(r => { if (r) ok(r); }), 2000);
      rede.then(r => { clearTimeout(t); ok(r); }, () => { clearTimeout(t); reserva(req).then(r => r ? ok(r) : no(new Error('sem rede')), no); });
    }));
    return;
  }
  // Bibliotecas e fontes: cache primeiro
  e.respondWith(caches.match(req).then(r => r || fetch(req).then(x => guarda(req, x))));
});
