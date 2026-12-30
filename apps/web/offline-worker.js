// The build replaces these tokens with the immutable shell name and its file list.
const shellName = __CACHE_NAME__;
const shellFiles = __SHELL_FILES__;
const programmePath = "/api/v1/programme";
const commerceHost = self.location.hostname === "ssbs.app" || ["localhost", "127.0.0.1"].includes(self.location.hostname);
const statusPath = "/api/v1/entrance-status";
const pendingChecks = new Map();
let programmeFetchedAt = 0;
const configPath = "/api/v1/config";
const largeRoomPrint = /^\/programme\/rooms\/(?:street|tickets|live|account)(?:-portrait)?\.webp$/;
const phonePrint = /-phone\.avif$/;
const deskPrint = /\/([a-f0-9]+)-(street|tickets|live|account)-desk\.avif$/;
const handsetPrint = /-handset\.webp$/;
const verifier = "/verify-offline.html";
const venueMedia = /^\/media\/[a-f0-9]{64}\.webp$/;
const uiPath = /^\/(?:$|(?:live|stage|admin|control|lottery|tickets|claims|account|checkout|prizes|results|verify|login|recover|signup)(?:\/|$))/;

self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(shellName);
  const settings = commerceHost ? [configPath, programmePath] : [configPath];
  const settingsController = new AbortController();
  const settingsDeadline = setTimeout(() => settingsController.abort(), 6500);
  const prime = Promise.allSettled(settings.map(async path => {
    await cache.add(new Request(path, {signal: settingsController.signal, priority: "high"}));
    if (path === programmePath) programmeFetchedAt = Date.now();
  })).finally(() => clearTimeout(settingsDeadline));
  const studentHost = self.location.hostname === "ssbs.app";
  // Street art belongs to an earlier homepage. The current one uses the
  // ranked prize originals, which are cached as visitors see them.
  const needed = path => {
    if (/^\/programme\/rooms\/street|^\/assets\/[a-f0-9]+-street-/.test(path)) return false;
    if (!studentHost) return true;
    return !/^\/assets\/(?:Admin|StaffLogin|StaffAccess|FirstPasskey|Desk|Stage|staff)-/.test(path) &&
      !/^\/programme\/(?:box|stage)\.webp$/.test(path);
  };
  const core = shellFiles.filter(path => path === "/index.html" || (path.startsWith("/assets/") && needed(path) && !deskPrint.test(path)) || (handsetPrint.test(path) && needed(path)));
  core.push(verifier);
  // /stage serves the same generic document on public, admin, projector and venue hosts.
  const [generic] = await Promise.all([fetch("/stage", { cache: "reload" }), Promise.all(core.filter(path => path !== "/index.html").map(async path => {
    const reusable = path.startsWith("/assets/") && await caches.match(path);
    if (reusable) await cache.put(path, reusable);
    else await cache.add(new Request(path, {priority: "low"}));
  }))]);
  if (!generic.ok || !generic.headers.get("content-type")?.includes("text/html")) throw Error("Missing offline shell");
  await cache.put("/index.html", generic);
  const optional = shellFiles.filter(path => needed(path) && !core.includes(path) && !largeRoomPrint.test(path) && !deskPrint.test(path) && !handsetPrint.test(path));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  // A stalled photograph must not prevent the ballot and controls from working offline.
  try {
    // Limit background work so it cannot occupy every connection during tab changes.
    async function warmNext() {
      while (optional.length && !controller.signal.aborted) {
        const path = optional.shift();
        await cache.add(new Request(path, {signal: controller.signal, priority: "low"})).catch(() => {});
      }
    }
    await Promise.all([warmNext(), warmNext()]);
  } finally { clearTimeout(timeout); }
  await prime;
  await self.skipWaiting();
})()));
// No visitor may keep running an earlier release: every older shell is removed,
// and open student pages reload once into this release. Live, projection and staff
// screens are left alone so an update never interrupts a running show.
const keepOpen = /^\/(?:live|stage|control|admin|touch-id)(?:\/|$)/;
self.addEventListener("activate", event => event.waitUntil((async () => {
  const previous = (await caches.keys()).filter(key => key.startsWith("nyp-shell-") && key !== shellName);
  await Promise.all(previous.map(key => caches.delete(key)));
  if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
  await self.clients.claim();
  if (!previous.length) return;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  await Promise.all(windows.map(client => {
    const path = new URL(client.url).pathname;
    return keepOpen.test(path) ? undefined : client.navigate(client.url).catch(error => console.warn("reload", String(error)));
  }));
})()));

async function currentPage(event) {
  const controller = new AbortController();
  let timer;
  const stalled = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(Error("stalled")); }, 4000); });
  const shell = () => caches.match("/index.html", { cacheName: shellName });
  try {
    const response = await Promise.race([
      Promise.resolve(event.preloadResponse).then(preloaded => preloaded || fetch(event.request, { signal: controller.signal })),
      stalled,
    ]);
    return response.status < 500 ? response : (await shell()) || response;
  } catch (error) {
    const saved = await shell();
    if (saved) return saved;
    throw error;
  } finally { clearTimeout(timer); }
}

async function networkFirst(request, fallback, saveOnSuccess, event) {
  const cache = await caches.open(shellName);
  const cached = await cache.match(fallback);
  // The small gallery prints travel with the shell. Fetch full-size paintings only on a visit.
  const desktop = deskPrint.exec(fallback);
  const small = desktop ? "/programme/rooms/" + desktop[2] + "-small.webp" : fallback.replace(/(?:-portrait|-handset)?\.webp$/, "-small.webp");
  const saved = cached || ((desktop || largeRoomPrint.test(fallback) || handsetPrint.test(fallback)) && await cache.match(small));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), saved ? 3500 : 15000);
  try {
    const response = await fetch(request, {signal: controller.signal});
    if (response.status >= 500 && saved) return saved;
    if (response.ok && saveOnSuccess) {
      event.waitUntil(cache.put(fallback, response.clone()).catch(() => {}));
    }
    return response;
  } catch (error) {
    if (saved) return saved;
    throw error;
  } finally { clearTimeout(timer); }
}

async function publicProgramme(request, event) {
  const cache = await caches.open(shellName);
  const saved = await cache.match(programmePath);
  if (saved && self.navigator.onLine && Date.now() - programmeFetchedAt < 5000) return saved;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), saved ? 1800 : 8000);
  try {
    const fresh = await fetch(request, { signal: controller.signal });
    if (fresh.ok && fresh.headers.get("content-type")?.includes("application/json")) {
      event.waitUntil(cache.put(programmePath, fresh.clone()).then(() => { programmeFetchedAt = Date.now(); }).catch(() => {}));
      return fresh;
    }
    if (!saved || fresh.status < 500) return fresh;
  } catch (error) {
    if (!saved) throw error;
  } finally { clearTimeout(timeout); }
  programmeFetchedAt = 0; // Recheck the server on reconnect, even within the five-second window.
  const catalogue = await saved.json();
  return new Response(JSON.stringify({ ...catalogue, offlineCopy: true }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

async function medium(request, event) {
  const cache = await caches.open("nyp-stage-media");
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok && /^image\/(?:webp|png|jpeg)\b/.test(response.headers.get("content-type") || "")) {
    // Stream the original to the browser while the offline copy is written.
    event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
  }
  return response;
}
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname === statusPath && pendingChecks.has(event.clientId)) {
    const pending = pendingChecks.get(event.clientId);
    pendingChecks.delete(event.clientId);
    event.respondWith(pending);
  } else if (commerceHost && url.pathname === programmePath && !url.search) {
    event.respondWith(publicProgramme(request, event));
  } else if (url.pathname === configPath || url.pathname === verifier) {
    event.respondWith(networkFirst(request, url.pathname, true, event));
  } else if (url.pathname.startsWith("/assets/") && !shellFiles.includes(url.pathname)) {
    event.respondWith(caches.match(request, { cacheName: shellName }).then(saved => saved || fetch(request)));
  } else if (venueMedia.test(url.pathname) || /^\/programme\/regular-2027\/[a-z0-9-]+\.(?:jpg|png)$/.test(url.pathname) || /^\/programme\/prize-2027\/[1-8]\.png$/.test(url.pathname)) {
    event.respondWith(medium(request, event));
  } else if (shellFiles.includes(url.pathname) && request.mode !== "navigate") {
    event.respondWith(caches.open(shellName).then(async cache =>
      await cache.match(url.pathname) || networkFirst(request, url.pathname, true, event)));
  } else if (request.mode === "navigate" && uiPath.test(url.pathname)) {
    // Overlap a fresh audience check with reading the cached JS. A completed result
    // is never stored or replayed, and only this navigation's client can join it.
    const client = event.resultingClientId;
    if (client && self.location.hostname === "ssbs.app" && /^\/(?:|lottery|prizes|live|account)$/.test(url.pathname)) {
      const pending = fetch(statusPath, {cache:"no-store", signal:AbortSignal.timeout(3000)});
      pendingChecks.set(client, pending);
      event.waitUntil(pending.catch(() => {}).finally(() => {
        if (pendingChecks.get(client) === pending) pendingChecks.delete(client);
      }));
    }
    // Pages always come from the network so a visitor sees the current release. The
    // generic shell is replayed only offline or when the network stalls; a server-rendered
    // page reflects a specific live state and is never stored.
    event.respondWith(currentPage(event));
  }
});
