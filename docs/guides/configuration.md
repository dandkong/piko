# Configuration

English | [中文](configuration.zh-CN.md)

Piko uses `~/.piko` by default. To change it, set `PIKO_HOME` to an absolute path in the process environment before startup. The following files belong in its `config/` directory. Never commit credentials or bundle them with the client.

- `piko.json`: application behavior and model role selection.
- `mcp.json`: optional MCP servers; see the [MCP reference](../features/mcp.md) (Chinese).
- `models.json`: model catalog, custom providers and optional model API keys.
- `auth.json`: model credentials; takes precedence over model keys in `models.json`.
- `.env`: required access key and optional backend deployment settings and tool credentials. Keep it private (`chmod 600`).

## Before the first launch

On the backend machine, create `~/.piko/config/` (or `PIKO_HOME/config/` if customized). In a private `.env` file there, set `PIKO_ACCESS_KEY=YOUR_RANDOM_VALUE`. Replace the placeholder with a long random value. This is the sign-in key for the web and native apps, not a model API key. Changing it and restarting invalidates existing sessions. For local-only access, add `PIKO_HOST=127.0.0.1` on a separate line.

The backend checks the access key before initializing missing `piko.json`, `models.json` and `mcp.json` files. It does not create `.env` or supply model credentials.

For a built-in model, add its credential to `auth.json`, for example:

```json
{
  "deepseek": { "type": "api_key", "key": "YOUR_API_KEY" }
}
```

Replace `YOUR_API_KEY` with your provider key. After starting Piko, sign in with the access key and choose **Settings → Default model**. In Telegram, use `/settings` in any linked bot to change workspace defaults. `/models` changes only the assistant linked to that bot. If the list is empty, check the provider ID and credential in `auth.json` and restart the backend after changes. Piko does not read model credentials from environment variables.

## Application behavior and model roles

`piko.json` has version `1` and uses a strict schema; unknown fields or incorrect types are rejected. The following example shows the main behavior fields. Replace model IDs with your own values; the example leaves Telegram disabled.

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

`agent.profiles.default` is the workspace default. Side chats use it, as do assistants without an override and background work without a `background` profile. The main assistant and each additional assistant can override their own model and thinking level independently. Changes do not interrupt a running reply.

The search provider order must be nonempty, contain no duplicates, and use known provider names. Search tries configured providers with credentials in order, falling back on upstream errors; an empty result is successful and does not trigger a fallback. Disabling a web tool removes it from the agent's tool set.

## Deployment environment

Set `PIKO_HOME` in the process environment before startup; it is the absolute data directory and defaults to `~/.piko`. Other deployment settings and tool credentials can be placed in the process environment or private `PIKO_HOME/config/.env`:

| Variable | Purpose |
| --- | --- |
| `PIKO_ACCESS_KEY` | Required single-user sign-in key. |
| `PIKO_WORKSPACE` | Optional absolute workspace path; defaults to `PIKO_HOME/workspace`. |
| `PIKO_HOST`, `PIKO_PORT` | Bind address and port; defaults are `0.0.0.0` and `8787`. |
| `BRAVE_SEARCH_API_KEY`, `EXA_API_KEY`, `TAVILY_API_KEY`, `DEEPSEEK_API_KEY` | Search credentials; Exa and DeepSeek keys also enable their respective extraction providers. |
| `FIRECRAWL_API_KEY` | Enables the Firecrawl extraction provider. |

Process environment values override `config/.env`, including explicit empty values. Shell tools receive the merged environment, including credentials; do not print values in chat or logs, or pass them to untrusted programs. Environment variables do not override JSON behavior or supply model credentials. Changes to deployment settings, catalog, credentials and tool/channel behavior require restarting the backend; model role choices apply at a safe admission boundary.

## Custom model provider

For an OpenAI-compatible endpoint, add a provider and its models to `models.json` (replace the example endpoint and model metadata with your provider's values):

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

Use the same provider ID in `auth.json`: `{ "custom": { "type": "api_key", "key": "YOUR_API_KEY" } }`. You can instead put `apiKey` on the provider in `models.json`; `auth.json` takes precedence. The configuration is strictly validated. Do not place API keys in URLs or expose them in frontend environment variables.

## Optional Telegram

Save your numeric Telegram user ID in **Settings → Telegram**. Create a bot with BotFather and turn off topics. Select an assistant’s avatar, link its token under **Telegram**, save the profile, then send `/start` to that bot in a private chat. Each assistant, including the main one, can have its own bot. The allowed user ID applies to all of them.

Upgrading an existing installation? [Migrate the assistant directory](deployment.md#upgrading-an-existing-installation) before startup. Bot credentials are stored in the database, not in `piko.json`. Keep backups private.

## Optional web tools

Web search and extraction are enabled by default. Add provider keys to private `config/.env` or the process environment as needed: `BRAVE_SEARCH_API_KEY`, `EXA_API_KEY`, `TAVILY_API_KEY`, `DEEPSEEK_API_KEY`, and `FIRECRAWL_API_KEY`. These keys are separate from model credentials. Search only uses configured providers; without any keys it reports that search is not configured. Configure tool behavior and search provider order in `piko.json`.

For provider-specific request options, `headersEnv`, keyless providers, OAuth entries and the full schema, see the detailed [configuration reference](../operations/configuration.md) and [model runtime reference](../operations/agent-runtime.md) (Chinese). `headersEnv` contains environment variable names, never header values; do not place credentials in URLs or frontend builds.

Tool credentials and deployment settings are read when the backend starts. Stop the foreground process, make changes, then start it again. App model selection takes effect at the next safe admission boundary.

**Security:** the API uses a single-user access key. HTTP does not encrypt credentials or content. The assistant can run commands and access files with the backend account's permissions; the workspace is not a sandbox.
