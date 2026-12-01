/* Gatekeeper. Every request under <site>/p/<folder>/... is fetched from the private "portal" bucket
   with the signed-in user's session. The service decides whether this user may read the folder. */
const AUTH_CACHE = 'portal-auth', AUTH_KEY = '/__auth__';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  svg: 'image/svg+xml', pdf: 'application/pdf' };
let auth = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'auth') {
    auth = d.token ? { token: d.token, url: d.url, key: d.key } : null;
    e.waitUntil(caches.open(AUTH_CACHE).then(c => auth ? c.put(AUTH_KEY, new Response(JSON.stringify(auth))) : c.delete(AUTH_KEY))
      .then(() => e.ports[0] && e.ports[0].postMessage('ok')));
  }
});

async function getAuth() {
  if (auth) return auth;
  const r = await (await caches.open(AUTH_CACHE)).match(AUTH_KEY);
  auth = r ? await r.json() : null;
  return auth;
}

const page = (status, text) => new Response(
  `<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:sans-serif;padding:40px;color:#4B382D;background:#F5F1EA">${text}</body>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

async function serve(path) {
  const a = await getAuth();
  if (!a) return page(401, 'צריך להתחבר כדי לראות את הדף הזה.');
  if (!path || path.endsWith('/')) path += 'index.html';
  const obj = path.split('/').map(s => encodeURIComponent(decodeURIComponent(s))).join('/');
  const r = await fetch(`${a.url}/storage/v1/object/authenticated/portal/${obj}`,
    { headers: { Authorization: 'Bearer ' + a.token, apikey: a.key } });
  if (!r.ok) return page(r.status === 404 || r.status === 400 ? 403 : r.status, 'אין הרשאה לדף הזה, או שהוא לא קיים.');
  const ext = path.split('.').pop().toLowerCase();
  return new Response(r.body, { status: 200, headers: {
    'Content-Type': TYPES[ext] || r.headers.get('Content-Type') || 'application/octet-stream',
    'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  const scope = new URL(self.registration.scope).pathname;          // e.g. /peretz-portal/
  if (u.origin !== location.origin || !u.pathname.startsWith(scope + 'p/')) return;
  e.respondWith(serve(u.pathname.slice((scope + 'p/').length)).catch(() => page(502, 'לא ניתן לטעון את הדף כרגע.')));
});
