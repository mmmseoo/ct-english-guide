// Offline support for the CT English guide app.
// The page, sentences.txt and the voice-file list are always checked online first;
// each voice file is saved on the device once it is fetched.
const CACHE = "ct-english-guide-v4";
const AUDIO_CACHE = "ct-english-guide-audio";
const CORE = [
  "./",
  "./index.html",
  "./sentences.txt",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./fonts/atkinson-hyperlegible-latin-400-normal.woff2",
  "./fonts/atkinson-hyperlegible-latin-700-normal.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== AUDIO_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Online first (always asking the server for the newest copy), saved copy when offline.
function networkFirst(event, url, key, isPage) {
  event.respondWith(
    fetch(new Request(url, { cache: "no-cache", credentials: "same-origin" }))
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {}));
        }
        return res;
      })
      .catch(() => caches.open(CACHE)
        .then((cache) => cache.match(key).then((hit) => hit || (isPage ? cache.match("./") : undefined)))
        .then((hit) => hit || Response.error()))
  );
}

function typeFor(url) {
  if (/\.wav(\?|$)/i.test(url)) return "audio/wav";
  if (/\.m4a(\?|$)/i.test(url)) return "audio/mp4";
  return "audio/mpeg";
}

// Safari asks for audio in byte ranges; answer from the saved copy with 206 Partial Content.
async function partial(req, res) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get("range") || "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return res;
  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  let start;
  let end;
  if (m[1] === "") {
    start = Math.max(size - Number(m[2]), 0);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  }
  const body = buf.slice(start, end + 1);
  return new Response(body, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": res.headers.get("Content-Type") || typeFor(req.url),
      "Content-Range": "bytes " + start + "-" + end + "/" + size,
      "Content-Length": String(body.byteLength),
      "Accept-Ranges": "bytes"
    }
  });
}

// Voice files: the saved copy if there is one, otherwise download the whole file once and save it.
// The page adds ?v=<fingerprint>&s=<size> to each file, so a changed sentence gets a new address.
async function audio(req) {
  const cache = await caches.open(AUDIO_CACHE);
  let res = await cache.match(req.url);
  if (!res) {
    const net = await fetch(req.url, { cache: "no-cache" });
    if (net.status !== 200) return net;
    const buf = await net.arrayBuffer();
    const type = net.headers.get("Content-Type") || typeFor(req.url);
    res = new Response(buf, { status: 200, headers: { "Content-Type": type, "Content-Length": String(buf.byteLength), "Accept-Ranges": "bytes" } });
    const expect = Number(new URL(req.url).searchParams.get("s") || 0);
    // If the size doesn't match the list, this is an old copy still being served; don't keep it.
    if (!expect || expect === buf.byteLength) await cache.put(req.url, res.clone());
  }
  return req.headers.has("range") ? partial(req, res) : res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    networkFirst(event, req.url, "./index.html", true);
    return;
  }
  if (/\/sentences\.txt$/.test(url.pathname)) {
    networkFirst(event, req.url, "./sentences.txt", false);
    return;
  }
  if (/\/audio\/index\.json$/.test(url.pathname)) {
    networkFirst(event, req.url, "./audio/index.json", false);
    return;
  }
  if (/\/audio\/[^/]+$/.test(url.pathname)) {
    event.respondWith(audio(req));
    return;
  }

  // Icons, fonts, manifest: saved copy first, network as backup.
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.status === 200) {
        const copy = res.clone();
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {}));
      }
      return res;
    }))
  );
});
