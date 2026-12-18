# 莲斋对话

基于 [NextChat](https://github.com/ChatGPTNextWeb/ChatGPT-Next-Web) 精简改版的个人中文 AI 对话站。

在线地址：<https://chat.dhxlsfn.dpdns.org>

## 改版内容

- **只留中文**：仅保留简体中文界面，删除其他语言包与多语言 README
- **莲斋主题**：宣纸米色底、墨色字、朱砂红点缀、衬线字体，与 `liuyao.dhxlsfn.dpdns.org` 风格一致，支持浅色 / 深色
- **精简设置**：只保留头像、发送键、主题、字号、面具启动页、提示词、模型接口、模型参数与数据重置；移除更新检查、云同步、TTS、实时语音、余额查询、SaaS 推广等
- **精简侧栏**：移除发现页、MCP 入口与 GitHub 外链，保留面具与新建对话
- **纯静态部署**：`out/` 直接部署到 Cloudflare Pages，无后端

## 本地开发

```bash
npm install
npm run dev      # 开发
npm run export   # 静态导出到 out/
```

Cloudflare Pages 配置：构建命令 `yarn export`，输出目录 `out`。

## 使用说明

1. 打开站点，点击左下角齿轮进入 **设置**
2. 在「模型接口」选择服务商（OpenAI 兼容接口选「OpenAI 兼容」），填写接口地址与 API Key
3. 如有额外模型，在「自定义模型名」用英文逗号填写，例如 `qwen-plus,qwen-max,deepseek-chat`
4. 在「模型」下拉中选择模型即可对话

> 静态部署无服务端，API Key 仅保存在当前浏览器 localStorage 中。

## 许可证

MIT，遵循上游 NextChat 协议。
