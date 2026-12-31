# Piko

中文 | [English](README.md)

**给日常留一点空间。由 Pi Durable 驱动。**

Piko 是基于 Pi Durable 的自托管个人助理。你可以在网页上开始一段对话，出门后用 Telegram 接着聊。笔记、任务和文件保存在运行 Piko 的机器上，模型请求发往你配置的供应商。

## Piko 能做什么？

- **接着聊，也能分开聊。** Web 和 Telegram 主 Bot 共用主会话。临时换个话题，可以在应用里开旁聊；需要长期分工，可以创建常驻助手，分别设置指令、保留对话，还能各自绑定 Bot。
- **边聊边做。** 让 Piko 在后台调研，自己继续聊天。需要反复做的事可以保存为任务，手动运行、指定时间执行一次或定期执行，在「任务」里查看历史结果。
- **留下成果。** 让 Piko 把报告保存到 `artifacts/`，在「产物」里预览或下载。用 Telegram 时，可以让助手直接把文件作为附件发来。
- **复用之前的工作。** Piko 可以搜索聊天历史和查阅共享 Wiki。点助手头像即可修正长期记忆，或按时间回看每日记录。还可以添加技能、接入 MCP 工具，或配置网页搜索与提取。

> 试试这样说：「每周五下午五点，回顾这周的笔记，整理还没解决的问题，把周报放到 `artifacts/weekly/`。」

## 界面截图

**桌面 Web**

![桌面 Web · 主会话和助手侧栏](docs/screenshots/chat-web.png)

<p align="center">
  <img src="docs/screenshots/tasks-web.png" width="49%" alt="桌面 Web · 任务及所属助手" />
  <img src="docs/screenshots/artifacts-web.png" width="49%" alt="桌面 Web · 产物目录" />
</p>

**手机 Web**

<p align="center">
  <img src="docs/screenshots/chat.png" width="32%" alt="手机 Web · 主会话" />
  <img src="docs/screenshots/tasks.png" width="32%" alt="手机 Web · 任务及所属助手" />
  <img src="docs/screenshots/artifacts.png" width="32%" alt="手机 Web · 产物目录" />
</p>

*截图使用虚构数据。手机图展示窄屏网页，不是原生 App 截图。*

## 在本机运行

**旧版升级**：请先停服并[迁移助手名录](docs/operations/storage.md#主助手配置与升级)，再启动新版。全新安装无需迁移。

需要 Bun 1.4+ 和 Node.js。在仓库根目录安装后端和 Expo / React Native 客户端依赖：

```bash
bun install --frozen-lockfile
bun install --cwd apps/mobile --frozen-lockfile
```

1. **启动前**[创建私有配置](docs/guides/configuration.zh-CN.md#首次启动前)。在 `~/.piko/config/.env` 中设置 `PIKO_ACCESS_KEY`，另在 `auth.json` 或 `models.json` 中配置模型供应商。仅本机使用时，建议设置 `PIKO_HOST=127.0.0.1`。
2. 运行 `bun run dev:web`，打开 [Expo Web](http://localhost:8081)。API 默认监听 `0.0.0.0:8787`。
3. 用 Piko 访问密钥登录，不要填写供应商的 API Key。在「设置 → 默认模型」中选择模型，即可开始对话。

单进程运行见[源码运行指南](docs/guides/deployment.zh-CN.md)。开发检查使用 `bun run typecheck` 和 `bun run build:web`。更多配置、备份与功能说明见[文档索引](docs/README.md)。

## 状态与安全

Piko 仍在开发中，功能和数据格式可能变化；iOS / Android 尚未全面真机验证，也没有正式发布的移动端安装包。

文件和命令工具使用后端账户的权限，工作区不是沙箱。HTTP 不加密凭据和内容，远程访问应使用 HTTPS 或受信网络。

配置、会话数据、附件和默认工作区位于 `~/.piko`；请保护凭据并定期[备份数据](docs/guides/storage.zh-CN.md)。

## 许可证

[MIT](LICENSE)
