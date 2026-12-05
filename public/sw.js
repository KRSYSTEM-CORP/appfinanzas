// KR POS service worker.
//
// What this does, and — just as important — what it deliberately does NOT
// do: it does NOT try to cache the real, dynamic "/pos" page's rendered
// HTML (that page always needs a live session/catalog check — see
// app/pos/page.tsx — and caching a personalized, per-request response would
// be fragile and could even leak one company's data into another's cached
// copy). Instead, while online, it caches the separate, always-generic
// "/pos/offline" shell (see app/pos/offline/page.tsx) — a page with no
// server data of its own, which reads everything it needs from IndexedDB
// (see lib/offline/db.ts). When a navigation fails because there's no network,
// this worker redirects to "/pos/offline" (never serves cached content under
// a different URL, which would desync the address bar from Next's router).
//
// CACHE_VERSION is bumped by hand on any deploy that changes this file or
// anything /pos/offline depends on (mirrors DB_VERSION's manual-bump
// convention in lib/offline/db.ts) — the browser detects sw.js's bytes
// changed and runs a fresh install/activate cycle, which re-warms the cache
// and (in activate, below) deletes the previous version's bucket. Everything
// outside this shell (Inventario, Reportes, Compras, Contabilidad, ...) is
// intentionally left uncached; if opened offline, the navigation falls back
// to the POS offline shell, which remains the only screen that works offline.
//
// EMERGENCY KILL SWITCH: if a bad version of this file ever ships, bump
// CACHE_VERSION to the literal string "disabled" and deploy — activate()
// below detects that, deletes every cache this worker owns, and unregisters
// itself, so every open tab falls back to the old plain network-passthrough
// behavior on its next load without anyone needing to clear site data by
// hand.
const CACHE_VERSION = "v10";
const CACHE_NAME = `kr-pos-shell-${CACHE_VERSION}`;
const OFFLINE_SHELL_PATH = "/pos/offline";
// Main app entry points that redirect to the offline shell. Other application
// routes also fall back there in the navigation handler, so reopening the app
// on /home or /inventory never leaves a blank browser view.
// Logos de bancos y métodos de pago (Zelle, Binance, PayPal...) y marca: son
// estáticos y pequeños; se precargan para que el cobro y el comprobante los
// muestren sin internet.
const STATIC_LOGOS = [
  "zelle", "binance", "paypal", "banesco", "mercantil", "provincial", "bdv", "bnc", "bicentenario",
  "bancaribe", "bod", "exterior", "plaza", "banplus", "bancamiga", "bfc", "r4", "sofitasa", "tesoro",
  "activo", "bancrecer", "caroni", "cienbanco", "delsur", "vzlacredito",
].map((k) => `/banks/${k}.png`);
const OFFLINE_FALLBACK_PATHS = new Set(["/", "/pos", OFFLINE_SHELL_PATH]);

// Una red "colgada" (señal débil del teléfono) nunca responde ni falla: sin
// límite, la navegación queda pegada en blanco. Tras este tiempo se trata como
// sin conexión y se muestra el shell de venta offline.
const NAVIGATION_TIMEOUT_MS = 8000;
function fetchWithTimeout(request, ms, init = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(t));
}

// Tope de fotos de producto guardadas: sin límite el caché crece con cada foto
// vista (y con cada cambio de ?v=). Al pasarlo se borran las más antiguas
// (cache.keys() devuelve el orden de inserción).
const MAX_PRODUCT_IMAGES = 400;
async function cachePutImage(cache, request, response) {
  await cachePut(cache, request, response);
  const keys = (await cache.keys()).filter((k) => /^\/api\/products\/[^/]+\/image$/.test(new URL(k.url).pathname));
  const extra = keys.length - MAX_PRODUCT_IMAGES;
  for (let i = 0; i < extra; i++) await cache.delete(keys[i]);
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  if (CACHE_VERSION === "disabled") return;
  event.waitUntil(warmShellCache());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      if (CACHE_VERSION === "disabled") {
        await Promise.all(keys.map((k) => caches.delete(k)));
        await self.registration.unregister();
        await self.clients.claim();
        return;
      }
      // Drop every cache bucket from a previous CACHE_VERSION — keys() only
      // ever contains buckets this same origin's service worker created, so
      // this can't touch anything unrelated.
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

// The Cache API stores a fetched Response's body already decoded (gzip/br
// undone) — but the ORIGINAL response headers, including "content-encoding"
// and "transfer-encoding", are kept as-is on the stored Response. Replaying
// that stored Response later to satisfy a real navigation makes Chrome try
// to gunzip an already-decoded body (since it trusts "content-encoding:
// gzip"), which fails and shows Chrome's own network-error page instead of
// the offline shell — silently, with no console error tying it back to this.
// Every cache.put() in this file goes through this helper instead of storing
// a fetch() response directly, specifically to avoid that trap.
async function cachePut(cache, request, response) {
  const headers = new Headers(response.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  const body = await response.arrayBuffer();
  const clean = new Response(body, { status: response.status, statusText: response.statusText, headers });
  await cache.put(request, clean);
}

// Fetches the offline shell page while online and stores the response, then
// scans its HTML for the JS/CSS chunk URLs it actually references and caches
// those too — this is what lets a fully cold tab (never having visited
// /pos/offline itself) still get a working offline shell just from having
// loaded /pos once, without needing to know Turbopack's content-hashed
// filenames ahead of time (there's no build-time manifest available to a
// hand-rolled worker like this one — see the AGENTS.md note on why this
// project can't use Serwist/Workbox).
async function warmShellCache() {
  try {
    const cache = await caches.open(CACHE_NAME);
    // Prioriza el shell: no dejes que logos opcionales retrasen la pantalla
    // que permite vender sin conexión. Toda solicitud tiene límite de tiempo.
    const res = await fetchWithTimeout(OFFLINE_SHELL_PATH, 8000, { credentials: "same-origin" });
    if (!res.ok) return;
    // Without a session the proxy redirects /pos/offline to /login and fetch()
    // follows it, so "ok" here would be the LOGIN page; caching that as the
    // offline shell leaves the cashier on a login form when the network drops.
    // Skip it; the page asks again (message "warm-shell") once signed in.
    if (res.redirected || new URL(res.url).pathname !== OFFLINE_SHELL_PATH) return;
    const html = await res.clone().text();
    const assetUrls = new Set();
    const re = /["'](\/_next\/static\/[^"']+\.(?:js|css))["']/g;
    let match;
    while ((match = re.exec(html))) assetUrls.add(match[1]);
    const assetResults = await Promise.all(
      Array.from(assetUrls).map(async (url) => {
        try {
          const assetRes = await fetchWithTimeout(url, 8000, { credentials: "same-origin" });
          if (!assetRes.ok) return false;
          await cachePut(cache, url, assetRes);
          return true;
        } catch {
          return false;
        }
      })
    );
    // Guarda el HTML solo si sus recursos están listos. Así no se sirve un
    // documento que dependa de chunks que todavía no llegaron al dispositivo.
    if (assetResults.every(Boolean)) await cachePut(cache, OFFLINE_SHELL_PATH, res);

    // Los logos son complementarios. Se preparan después y con timeout corto;
    // nunca bloquean que el trabajador instale el shell offline.
    void Promise.all(STATIC_LOGOS.map(async (u) => {
      try {
        if (await cache.match(u)) return;
        const r = await fetchWithTimeout(u, 2500);
        if (r.ok) await cachePut(cache, u, r);
      } catch {}
    }));
  } catch (err) {
    // No connectivity yet, or the fetch failed for some other reason — the
    // next successful online load (see lib/offline/use-catalog-sync.ts,
    // which triggers on every /pos render) gets another chance via the
    // fetch handler's own opportunistic caching below.
    console.error("[sw] warmShellCache failed:", err && err.stack ? err.stack : err);
  }
}

self.addEventListener("message", (event) => {
  if (CACHE_VERSION === "disabled") return;
  if (event.data && event.data.type === "warm-shell") event.waitUntil(warmShellCache());
});

self.addEventListener("fetch", (event) => {
  if (CACHE_VERSION === "disabled") return;
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // _next/static/* is content-hashed by Next itself — a given URL's bytes
  // never change, so cache-first here is always safe and also opportunistically
  // keeps the offline shell's chunks warm even if warmShellCache() above
  // missed one (e.g. the very first install raced a slow network).
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) caches.open(CACHE_NAME).then((c) => cachePut(c, request, res.clone()));
            return res;
          })
      )
    );
    return;
  }

  // Product photos are served by /api/products/[id]/image?v=<updatedAt> and no
  // longer travel inside the catalog snapshot, so cache them as they are seen
  // while online — that keeps /pos/offline showing photos. Cache-first is safe:
  // the ?v= in the URL changes whenever a product's photo does.
  if (request.method === "GET" && /^\/api\/products\/[^/]+\/image$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) caches.open(CACHE_NAME).then((c) => cachePutImage(c, request, res.clone()));
            return res;
          })
      )
    );
    return;
  }

  if (request.method === "GET" && (url.pathname.startsWith("/banks/") || url.pathname.startsWith("/brand/") || url.pathname.startsWith("/icons/"))) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) caches.open(CACHE_NAME).then((c) => cachePut(c, request, res.clone()));
            return res;
          })
      )
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const offlineFallback = async () => {
          if (url.pathname === OFFLINE_SHELL_PATH) {
            const cached = await caches.match(OFFLINE_SHELL_PATH);
            if (cached) return cached;
          } else if (OFFLINE_FALLBACK_PATHS.has(url.pathname)) {
            return Response.redirect(OFFLINE_SHELL_PATH, 302);
          } else {
            // Rutas administrativas necesitan internet. Al reabrir la app sin
            // red, lleva al usuario al POS offline en vez de dejar la vista vacía.
            return Response.redirect(OFFLINE_SHELL_PATH, 302);
          }
          return new Response(
            '<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KR POS sin conexión</title><body style="margin:0;background:#101820;color:#fff;font:16px system-ui;display:grid;min-height:100vh;place-items:center"><main style="max-width:30rem;padding:2rem;text-align:center"><h1>KR POS está sin conexión</h1><p>Conéctate una vez a internet para preparar el modo offline y vuelve a abrir la aplicación.</p></main></body></html>',
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        };
        if (self.navigator && self.navigator.onLine === false) return offlineFallback();
        try {
          return await fetchWithTimeout(request, NAVIGATION_TIMEOUT_MS);
        } catch {
          return offlineFallback();
        }
      })()
    );
    return;
  }

  // Everything else (API calls, images, fonts, other pages) goes straight to
  // the network, unchanged from before this rewrite.
});
