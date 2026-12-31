# 配置

[English](configuration.md) | 中文

默认数据目录为 `~/.piko`。如需更换，在启动前将进程环境变量 `PIKO_HOME` 设为绝对路径。以下文件均位于该目录的 `config/` 下。不要把凭据提交到仓库或打包进客户端。

- `piko.json`：应用行为和模型角色选择。
- `mcp.json`：可选 MCP Server 配置，详见 [MCP 工具](../features/mcp.md)。
- `models.json`：模型目录、自定义供应商及可选模型 API Key。
- `auth.json`：模型凭据，优先于 `models.json` 中的模型 Key。
- `.env`：必需的访问密钥及可选的后端部署参数和工具凭据；设置为私有权限（`chmod 600`）。

## 首次启动前

先在后端机器上创建 `~/.piko/config/`（使用自定义目录时为 `PIKO_HOME/config/`）。新建私有 `.env`，写入 `PIKO_ACCESS_KEY=你生成的长随机值`，不要照抄占位文字。它是 Web 和原生 App 的登录密钥，不是模型 API Key。修改后重启会使已有登录失效。仅本机使用时可另起一行写 `PIKO_HOST=127.0.0.1`。

后端会先检查访问密钥，再补齐缺失的 `piko.json`、`models.json` 和 `mcp.json`。不会自动创建 `.env` 或为你填写模型凭据。

例如，在 `auth.json` 中为内置模型配置凭据：

```json
{
  "deepseek": { "type": "api_key", "key": "YOUR_API_KEY" }
}
```

将 `YOUR_API_KEY` 换成实际的供应商密钥。启动后，用访问密钥登录，在「设置 → 默认模型」中选择模型。在 Telegram 向任意已绑定的 Bot 发送 `/settings` 可修改全局默认设置，`/models` 只修改当前助手。列表为空时检查 `auth.json` 的供应商 ID 和凭据，修改后重启后端。模型凭据不会从环境变量读取。

## 应用行为与模型角色

`piko.json` 采用版本 `1` 和严格 schema，未知字段或错误类型会被拒绝。以下示例展示主要字段；模型 ID 应替换为实际值，示例中 Telegram 保持关闭：

```json
{
  "version": 1,
  "agent": {
    "profiles": {
      "default": { "provider": "deepseek", "model": "deepseek-flash", "thinking": "off" }
    }
  },
  "channels": { "telegram": {} },
  "tools": {
    "web_search": { "enabled": true, "providers": ["brave", "exa", "tavily", "deepseek"] },
    "web_extract": { "enabled": true }
  }
}
```

`agent.profiles.default` 是全局默认值。所有旁聊、未单独选模型的助手和未指定 `background` 的后台工作使用它。主助手和常驻助手都能单独选择模型或思考强度，互不影响。切换不会打断当前回复。

搜索供应商列表须非空、无重复且使用已知名称。搜索按顺序尝试有凭据且支持该查询的供应商，仅上游失败时回退；空结果视为成功。关闭网页工具时，该工具从 Agent 工具集中移除。

## 部署环境

启动前在进程环境设置绝对路径 `PIKO_HOME`；默认值为 `~/.piko`。其他部署参数及工具凭据可放在进程环境或私有 `PIKO_HOME/config/.env`：

| 变量 | 用途 |
| --- | --- |
| `PIKO_ACCESS_KEY` | 必需的单用户登录密钥。 |
| `PIKO_WORKSPACE` | 可选绝对工作区路径，默认 `PIKO_HOME/workspace`。 |
| `PIKO_HOST`、`PIKO_PORT` | 监听地址和端口，默认 `0.0.0.0`、`8787`。 |
| `BRAVE_SEARCH_API_KEY`、`EXA_API_KEY`、`TAVILY_API_KEY`、`DEEPSEEK_API_KEY` | 搜索凭据；Exa 和 DeepSeek 的 Key 也用于对应提取服务。 |
| `FIRECRAWL_API_KEY` | 启用 Firecrawl 网页提取。 |

进程环境优先于 `config/.env`，显式空值也会覆盖；Shell 工具可读取合并后的全部环境，包括敏感凭据，不要将值输出到聊天或日志，也不要传给不可信程序。环境变量不覆盖 JSON 行为或提供模型凭据。部署参数、目录、凭据及工具/通道行为修改后须重启；模型角色选择在安全接纳边界生效。

## 自定义模型供应商

例如，在 `models.json` 添加兼容 OpenAI 的供应商和模型（地址与模型参数需替换成供应商的实际值）：

```json
{
  "providers": {
    "custom": {
      "api": "openai-completions",
      "baseUrl": "https://your-endpoint.example/v1",
      "models": [{
        "id": "your-model-id",
        "name": "My model",
        "reasoning": false,
        "input": ["text"],
        "contextWindow": 128000,
        "maxTokens": 4096
      }]
    }
  }
}
```

在 `auth.json` 中使用同一个供应商 ID：`{ "custom": { "type": "api_key", "key": "YOUR_API_KEY" } }`。也可在 `models.json` 的供应商中填写 `apiKey`；`auth.json` 优先。配置采用严格校验，不要把 Key 放进 URL 或前端环境变量。

## 可选 Telegram

在「设置 → Telegram」保存自己的数字用户 ID。在 BotFather 创建机器人、关闭话题模式，然后点助手头像，在 Telegram 中绑定 Token，保存资料并向该 Bot 私聊发送 `/start`。不需要先绑定主助手；改用户 ID 影响所有 Bot。见 [Telegram 通道](../features/telegram-channel.md)。

旧安装请在新版启动前[迁移助手名录](../operations/storage.md#主助手配置与升级)。Bot 凭据随数据库备份，不写入 `piko.json`。

## 可选网页工具

网页搜索和提取默认启用；按需在私有 `config/.env` 或进程环境设置 `BRAVE_SEARCH_API_KEY`、`EXA_API_KEY`、`TAVILY_API_KEY`、`DEEPSEEK_API_KEY` 和 `FIRECRAWL_API_KEY`。这些 Key 与模型凭据分开。搜索只使用已配置的供应商；没有任何 Key 时会报告未配置。工具开关和搜索供应商顺序在 `piko.json` 中设置。

全部字段和供应商专属选项见[详细配置说明](../operations/configuration.md)及[模型运行时说明](../operations/agent-runtime.md)。

工具凭据及部署参数在后端启动时读取，修改后停止前台进程并重新启动。App 模型选择在下一次安全接纳边界生效。

**安全：**API 使用单用户访问密钥。HTTP 不加密凭据和内容；助手可用后端账户权限执行命令和访问文件，工作区不是沙箱。
