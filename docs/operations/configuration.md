# 应用配置

Piko 将应用行为、模型配置和部署凭据分开管理；全局设置提供默认与后台模型、思考强度和 Telegram 用户 ID，不编辑供应商、模型凭据或工具。首次配置步骤见[用户指南](../guides/configuration.zh-CN.md)。

## 文件与职责

`PIKO_HOME` 由进程环境指定绝对路径，默认 `~/.piko`；不能由该目录内的配置定位自身。

```text
PIKO_HOME/config/
  piko.json     # 应用行为、Agent 角色、通道和内建工具
  mcp.json      # MCP Server 和工具暴露方式
  models.json   # 模型目录、能力、请求参数和可选供应商 apiKey
  auth.json     # Pi 格式模型凭据，优先于 models.json
  .env          # 部署参数、访问密钥及工具凭据，建议权限 0600
```

初始化只创建缺失配置和工作区模板，不覆盖用户内容；`auth.json` 由使用方提供。模型凭据只从 `auth.json` 或 `models.json` 读取，不回退环境变量。私有 `.env` 与进程环境合并时，进程环境优先；不影响 JSON 行为配置。

主助手和常驻助手的 Bot 都可通过[助手设置](../features/telegram-channel.md#配置与生命周期)绑定，Token 保存在 Durable 的助手设置，不放进工作区，也不会通过 API 返回。会话数据库备份含有这些 Token，请作为私有数据保管。

## JSON：行为和非敏感设置

`piko.json` 使用严格 schema，错误字段或类型拒绝启动；未指定默认模型时不自动选择目录首项：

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

切换模型时，原思考档不兼容就取最近的更高档，没有更高档就取最高可用档，并保存适配后的档。后台角色未配置时动态跟随全局默认模型，不跟随主助手的独立选择。Telegram 默认关闭；在 App 设置用户 ID 后，只有绑定 Bot 的助手会接入。搜索后端按配置顺序选择有凭据的供应商。MCP 单独配置，见 [MCP 工具](../features/mcp.md)。

模型供应商可在 `models.json` 使用 `providers.<id>.apiKey` 或通过 `auth.json` 提供凭据；`keyless` 与 apiKey 互斥。`headersEnv` 保存 header 对应的环境变量名，不保存值；不要把凭据放在 URL 中。模型字段和示例见[Agent 运行时](agent-runtime.md)。

## 环境：部署和凭据

| 环境变量 | 作用 |
| --- | --- |
| `PIKO_HOME` | 数据根目录，仅从进程环境读取 |
| `PIKO_WORKSPACE` | 工作区绝对路径；默认 PIKO_HOME/workspace |
| `PIKO_HOST` / `PIKO_PORT` | 后端监听地址，默认 `0.0.0.0:8787`；设为 `127.0.0.1` 可仅监听本机 |
| `PIKO_ACCESS_KEY` | 必需的单用户访问密钥；修改后重启使所有登录失效 |
| `PIKO_ALLOWED_ORIGINS` | 额外允许的跨源浏览器地址，逗号分隔；仅在开发或跨源部署时配置 |
| `BRAVE_SEARCH_API_KEY`、`EXA_API_KEY`、`TAVILY_API_KEY`、`DEEPSEEK_API_KEY`、`FIRECRAWL_API_KEY` | 可选网络工具凭据 |
| `headersEnv` 或 MCP 配置引用的变量 | 对应服务使用的后端凭据 |

配置示例见[用户指南](../guides/configuration.zh-CN.md)及[网络工具](../features/web-tools.md)。Shell 和 stdio MCP 子进程可能继承后端环境，包括敏感凭据；不要将凭据输出到聊天、日志或不可信程序。

## 修改、部署与安全

`channels.telegram.userId` 是唯一允许私聊的用户 ID（数字字符串）。不填时所有 Bot 暂停，绑定保留。新配置不含 `enabled`，不读取环境变量中的 Bot Token；旧安装见[一次性迁移](storage.md#主助手配置与升级)。

App 中的 Telegram 设置和绑定保存后生效。模型选择在安全边界热应用；手动修改模型目录、凭据、工具、通道及部署环境后重启。指导和技能刷新规则见[运行时生效时机](agent-runtime.md#更新的生效时机)。

API 使用访问密钥保护；远程使用时 HTTP 不加密凭据或内容，应使用 HTTPS 或受信网络。配置、凭据及完整备份应按敏感数据保护；详见[部署说明](deployment.md)和[存储说明](storage.md)。

## 跨实例互聊

默认关闭。在两端的 `piko.json` 中分别加入 `peerMessaging`，例如 NAS 端：

```json
{
  "peerMessaging": {
    "enabled": true,
    "peers": {
      "pc": {
        "url": "https://pc.example.net",
        "inboundTokenEnv": "PIKO_PEER_FROM_PC",
        "outboundTokenEnv": "PIKO_PEER_TO_PC"
      }
    }
  }
}
```

PC 端把 `nas` 配为对端，填 NAS 可达地址。每对实例使用两把不同的随机密钥（可用 `openssl rand -hex 32`），只放在两端的私有 `config/.env` 或进程环境中：**NAS 发出的密钥 = PC 接收的密钥；PC 发出的密钥 = NAS 接收的密钥**。环境变量名须以 `PIKO_` 开头，不复用 Piko 登录密钥。撤销配对时移除对应对端或换密钥，再重启服务。对端名用于回信地址和去重，不要给不同实例复用旧名字。

地址只填 HTTP(S) 源地址，不含子路径或凭据；建议用私有网络上的 HTTPS，或由受信加密隧道保护 HTTP。接反代时，将 `GET /peer/v1/assistants` 和 `POST /peer/v1/messages` 转给 Piko，并保留 Authorization 请求头。用出站密钥访问对端的助手列表可在不调用模型的情况下检查连通和鉴权。对端密钥不能登录 App API；只配对完全信任的实例，因为对方可以主动唤起助手并使用它已有的工具。

这是 Piko 专用协议，两端都要运行支持它的后端。使用方式见[跨实例互聊](../features/assistants.md#跨实例互聊)。
