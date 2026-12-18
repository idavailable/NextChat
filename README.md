# 莲斋对话

基于 [NextChat](https://github.com/ChatGPTNextWeb/ChatGPT-Next-Web) 精简改版的个人中文 AI 对话站。

在线地址：<https://chat.dhxlsfn.dpdns.org>

## 特点

- **只留中文**：仅保留简体中文界面
- **莲斋主题**：宣纸米色底、墨色字、朱砂红点缀、衬线字体，支持浅色 / 深色
- **默认 DeepSeek**：页面无需填 Key；`public/_worker.js` 作为 Cloudflare Pages Worker 代理 `/api/deepseek/*`，密钥读取 Pages 环境变量 `DEEPSEEK_API_KEY`
- **Upstash 云同步**：`app/store/sync.ts` 固定 Upstash 配置，`/api/upstash/*` 由 Worker 代理，设置页可一键同步 / 导出导入
- **精简设置**：头像、发送键、主题、字号、面具、提示词、模型参数（模型 / 温度 / max_tokens / 历史条数 / 压缩阈值）、云同步、数据重置；模型只列 `deepseek-v4-pro`、`deepseek-v4-flash`
- **精简侧栏**：去掉发现页、MCP 入口与 GitHub 外链
- **固定模型**：内置面具统一使用 `deepseek-v4-pro`

## 关键文件

- `public/_worker.js`：Pages Worker（`/api/config`、`/api/deepseek/*`、`/api/upstash/*`、静态资源与禁缓存头）
- `app/constant.ts`：`DEFAULT_MODELS` 仅保留 DeepSeek 模型
- `app/store/sync.ts`：固定 Upstash endpoint / apiKey
- `app/store/access.ts`：默认 DeepSeek + 同源代理 + 无需访问码

## 部署

Cloudflare Pages 项目 `nextchat`（Direct Upload，推送 GitHub 不会自动部署）：

```bash
yarn install --frozen-lockfile
yarn export
wrangler pages deploy out --project-name=nextchat --branch=main
```

- 构建输出目录：`out`
- Production 环境变量：`DEEPSEEK_API_KEY`（Pages 项目已配置）

## 本地开发

```bash
npm install
npm run dev
npm run export   # 静态导出到 out/（含 _worker.js）
```

> 本地 `npm run dev` 不会运行 `_worker.js` 的 `/api` 代理，需用 `wrangler pages dev out` 才能联调默认 DeepSeek。

## 许可证

MIT，遵循上游 NextChat 协议。
