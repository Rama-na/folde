/*
 * The site's own files, kept so it opens with no connection. Written by finish-static.
 *
 * Only addresses in FILES are ever stored, and that list is made from the build. Nothing
 * a person opens, makes or shares is written anywhere: shared files wait in this
 * worker's memory for the page that is about to open, and are let go when it takes them.
 */
const CACHE = "site-__VERSION__";
const FILES = __FILES__;

let shared = [];
let taken = () => undefined;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (request.method === "POST" && url.pathname === "/share/") {
    event.respondWith(receive(event));
    return;
  }
  if (request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  // Pages come from the network while there is one, so a new version shows up at once.
  // Everything else has its contents in its name.
  if (request.mode === "navigate" || url.pathname.endsWith(".txt")) event.respondWith(freshest(request, url));
  else event.respondWith(kept(request).then((found) => found || fetch(request)));
});

function kept(request) {
  return caches.open(CACHE).then((cache) => cache.match(request, { ignoreSearch: true }));
}

async function freshest(request, url) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 4000);
  try {
    return await fetch(request, { signal: stop.signal });
  } catch (error) {
    const found = await kept(request);
    if (found) return found;
    if (request.mode === "navigate") return (await kept(new Request("/"))) || Response.error();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function receive(event) {
  try {
    const form = await event.request.formData();
    shared = form.getAll("files").filter((item) => item instanceof File);
    // Stay awake until the page asks, or for as long as a slow phone might need.
    event.waitUntil(
      new Promise((resolve) => {
        taken = resolve;
        setTimeout(resolve, 25000);
      }),
    );
  } catch {
    shared = [];
  }
  return Response.redirect("/?shared=1", 303);
}

self.addEventListener("message", (event) => {
  if (event.data !== "take-shared") return;
  event.ports[0].postMessage(shared);
  shared = [];
  taken();
});
