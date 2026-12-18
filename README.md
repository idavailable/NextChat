# 莲斋对话

基于 [NextChat](https://github.com/ChatGPTNextWeb/ChatGPT-Next-Web) 精简改版的中文 AI 对话前端，莲斋宣纸主题，**仅适配 Cloudflare Pages**。

在线地址：<https://chat.dhxlsfn.dpdns.org>

## 特点

- **只留中文**：仅简体中文界面
- **莲斋主题**：宣纸米色底、墨色字、朱砂红点缀、衬线字体，支持浅色 / 深色
- **仅 DeepSeek**：默认 `deepseek-flash`，另可选 `deepseek-v4-pro`；前端请求同源 `/api/deepseek/*`，由 `public/_worker.js` 注入 Pages 环境变量 `DEEPSEEK_API_KEY`，页面无需填 Key
- **Upstash 云同步**：经 `/api/upstash/*` 代理，实例地址与 Token 由 Worker 从 Pages 环境变量 `UPSTASH_REDIS_REST_URL`、`UPSTASH_REDIS_REST_TOKEN` 注入，前端不保存密钥；设置页可同步 / 导出 / 导入
- **精简设置**：头像、发送键、主题、字号、面具、提示词、模型参数、云同步、数据重置
- **只适配 Cloudflare Pages**：已移除 Docker / Vercel / Tauri 桌面端 / GitHub Actions 等其他部署方式，以及多服务商、MCP、插件、Artifacts、TTS、Realtime、WebDAV、ShareGPT 等未用模块；`mermaid`、`emoji-picker-react` 改为按需加载

## 关键文件

- `public/_worker.js`：Pages Worker（`/api/config`、`/api/deepseek/*`、`/api/upstash/*`、静态资源与禁缓存头）
- `app/constant.ts`：`DEFAULT_MODELS` 仅保留 DeepSeek 模型
- `app/client/platforms/deepseek.ts`：唯一的模型客户端
- `app/store/sync.ts`：云同步状态（不再存 Upstash endpoint / apiKey）
- `app/store/access.ts`：默认 DeepSeek + 同源代理 + 无需访问码

## 部署（Cloudflare Pages Direct Upload）

```bash
yarn export   # 静态导出到 out/（含 _worker.js、_headers）
CLOUDFLARE_API_TOKEN=xxx CLOUDFLARE_ACCOUNT_ID=xxx \
  npx wrangler@3.99.0 pages deploy out --project-name=nextchat --branch=main
```

- Pages Production 环境变量：`DEEPSEEK_API_KEY`（DeepSeek 代理）、`UPSTASH_REDIS_REST_URL`、`UPSTASH_REDIS_REST_TOKEN`（云同步代理）
- 推送 GitHub 不会触发构建，需按上面命令部署，或自行在仓库配置 CF secrets 后用 wrangler 发布

## 本地开发

```bash
npm install
npm run dev      # 本地开发
npm run export   # 静态导出到 out/
```

> 本地 `npm run dev` 不会运行 `_worker.js` 的 `/api` 代理，联调默认 DeepSeek / 同步请用 `npx wrangler pages dev out`。

## 许可证

MIT，遵循上游 NextChat 协议。
