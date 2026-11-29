// Offline cache for the CT English guide app.
// This file is generated together with the voice recordings; the cache name
// changes whenever an app file changes, so phones pick up the new version.
const CACHE = "ct-english-guide-257bf93dd8";
const CORE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./fonts/atkinson-hyperlegible-latin-400-normal.woff2",
  "./fonts/atkinson-hyperlegible-latin-700-normal.woff2"
];
const AUDIO = [
  "./audio/021b82b4.mp3",
  "./audio/03c5d83c.mp3",
  "./audio/05a07aeb.mp3",
  "./audio/0c509532.mp3",
  "./audio/0cdeac28.mp3",
  "./audio/11c25501.mp3",
  "./audio/160a680a.mp3",
  "./audio/16d732ae.mp3",
  "./audio/1819e8d9.mp3",
  "./audio/18888d69.mp3",
  "./audio/1ca3bc24.mp3",
  "./audio/23a3e9e4.mp3",
  "./audio/2714d5ed.mp3",
  "./audio/2ac78fd2.mp3",
  "./audio/2c378809.mp3",
  "./audio/2c727213.mp3",
  "./audio/2ec6ff1c.mp3",
  "./audio/328e8d01.mp3",
  "./audio/3cd49c7e.mp3",
  "./audio/44ff61b5.mp3",
  "./audio/4d4249f4.mp3",
  "./audio/4de94037.mp3",
  "./audio/4fafab95.mp3",
  "./audio/509ad380.mp3",
  "./audio/5a98ad21.mp3",
  "./audio/67836f45.mp3",
  "./audio/6784cc75.mp3",
  "./audio/6d709def.mp3",
  "./audio/6da6f12a.mp3",
  "./audio/745c2311.mp3",
  "./audio/75f019e5.mp3",
  "./audio/7dba337a.mp3",
  "./audio/7f96c60e.mp3",
  "./audio/830af52c.mp3",
  "./audio/894079fc.mp3",
  "./audio/8c00acd4.mp3",
  "./audio/8d531794.mp3",
  "./audio/8f3fa8e9.mp3",
  "./audio/8fffda7d.mp3",
  "./audio/94f86f09.mp3",
  "./audio/95552879.mp3",
  "./audio/959a473a.mp3",
  "./audio/9c6c4252.mp3",
  "./audio/a5343dc8.mp3",
  "./audio/aadac664.mp3",
  "./audio/ad9f204a.mp3",
  "./audio/afb6ecad.mp3",
  "./audio/b127b39f.mp3",
  "./audio/b2e9bee5.mp3",
  "./audio/b40401a2.mp3",
  "./audio/bb85f615.mp3",
  "./audio/bfa3e5e0.mp3",
  "./audio/bfdf2a15.mp3",
  "./audio/c424b4c8.mp3",
  "./audio/c7420b33.mp3",
  "./audio/ca160191.mp3",
  "./audio/cbe7d64a.mp3",
  "./audio/cdf45695.mp3",
  "./audio/d0c6c6b4.mp3",
  "./audio/d1570387.mp3",
  "./audio/d26f50c3.mp3",
  "./audio/d3b32291.mp3",
  "./audio/d3e94031.mp3",
  "./audio/d5ea663c.mp3",
  "./audio/dd8473ca.mp3",
  "./audio/ddfd011e.mp3",
  "./audio/e03f421b.mp3",
  "./audio/e0f89032.mp3",
  "./audio/e12528c0.mp3",
  "./audio/e43bdda0.mp3",
  "./audio/ea80e3e0.mp3",
  "./audio/efdd8154.mp3",
  "./audio/f427d454.mp3",
  "./audio/f4bfbf17.mp3",
  "./audio/f7e6a509.mp3",
  "./audio/f80c3330.mp3",
  "./audio/fa18b162.mp3",
  "./audio/feb97412.mp3",
  "./audio/feff560a.mp3"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE).then(() =>
        // A missing recording must not stop the app from installing.
        Promise.allSettled(AUDIO.map((url) => cache.add(url)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Safari asks for audio in byte ranges; answer from the saved copy with 206 Partial Content.
async function partial(req, res) {
  const range = req.headers.get("range");
  const m = /^bytes=(\d*)-(\d*)$/.exec((range || "").trim());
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
      "Content-Type": res.headers.get("Content-Type") || "audio/mpeg",
      "Content-Range": "bytes " + start + "-" + end + "/" + size,
      "Content-Length": String(body.byteLength),
      "Accept-Ranges": "bytes"
    }
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Pages: try the network first so updates arrive, fall back to the saved copy offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html").then((hit) => hit || caches.match("./")))
    );
    return;
  }

  // Everything else (recordings, icons, fonts): saved copy first, network as backup.
  event.respondWith(
    caches.match(req, { ignoreVary: true }).then((hit) => {
      if (hit) return req.headers.has("range") ? partial(req, hit) : hit;
      return fetch(req).then((res) => {
        if (res.status === 200 && !req.headers.has("range")) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
