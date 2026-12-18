// 静态部署版本不需要 Service Worker。
// 这里负责清理旧版本残留的缓存与注册，避免旧的页面资源被缓存后继续显示旧界面。
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async function () {
    try {
      const keys = await caches.keys();
      if (keys.length) {
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      const regs = await navigator.serviceWorker.getRegistrations();
      if (regs.length) {
        await Promise.all(regs.map((reg) => reg.unregister()));
        window.location.reload();
      }
    } catch (e) {
      console.warn('ServiceWorker cleanup failed: ', e);
    }
  });
}
