// Makes the app work offline. The build fills in the two lines below (see
// offline.ts): every file of this build, and a name that changes with them.
const FILES = "__FILES__";
const CACHE = "__CACHE__";

/** How long a slow network gets before the saved copy opens instead. */
const PATIENCE = 4000;
const PAGE = "./index.html";

self.addEventListener("install", (event) => {
  // Past the browser's own cache, which can still have an older page.
  const requests = FILES.map((file) => new Request(file, { cache: "reload" }));
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(requests))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("hypatia-") && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

const savedPage = () => caches.open(CACHE).then((cache) => cache.match(PAGE));

/** The newest page if the network has it in time. What it answers is never
 *  kept: it can be the sign-in page of a school's wifi. */
async function openApp(request) {
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE));
  const fresh = fetch(request).catch(() => undefined);
  const answer = await Promise.race([fresh, late]);
  // A redirect goes to the browser as it is.
  if (answer && (answer.ok || answer.type === "opaqueredirect")) return answer;
  return (await savedPage()) ?? answer ?? (await fresh) ?? Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    request.mode === "navigate"
      ? openApp(request)
      : caches.open(CACHE).then(async (cache) => (await cache.match(request)) ?? fetch(request)),
  );
});
