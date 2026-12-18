// 流式请求走浏览器原生 fetch（Cloudflare Pages 部署，无 Tauri 桥接）
export function fetch(url: string, options?: RequestInit): Promise<Response> {
  return window.fetch(url, options);
}
