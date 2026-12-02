// Service worker tối giản: cho phép cài ứng dụng và mở được màn hình chính khi mất mạng.
// Không lưu dữ liệu tải video hay cấu hình, mọi yêu cầu khác đi thẳng ra mạng.
const CACHE = "shell-v1";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/icons/icon-192.png"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.mode !== "navigate" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && new URL(req.url).pathname === "/") caches.open(CACHE).then((c) => c.put("/", res.clone()));
        return res;
      })
      .catch(() => caches.match("/").then((r) => r || Response.error())),
  );
});
