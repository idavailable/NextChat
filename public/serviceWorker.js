// 旧版 Service Worker 的自毁脚本：
// 安装后立即接管并清空所有缓存，然后注销自己。
self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      } catch (e) {}
      await self.registration.unregister();
    })(),
  );
});
