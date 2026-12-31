# Piko

[中文](README.zh-CN.md) | English

**A little more room for everyday life. Powered by Pi Durable.**

Piko is a self-hosted personal assistant built on Pi Durable. Start a conversation on the web, pick it up in Telegram, and keep your notes, tasks and files on the machine that runs Piko. Model requests go to the provider you configure.

## What can I do with Piko?

- **Continue a conversation.** The web app and the main Telegram bot share one chat. Open a side chat in the app for a separate topic, or create a persistent assistant with its own instructions, conversation and optional bot.
- **Hand off work.** Ask Piko to research a question in the background while you keep chatting. For repeatable work, save a task and run it manually, once at a set time or on a schedule. Review past results in **Tasks**.
- **Keep the result.** Ask Piko to save a report in `artifacts/`. Open **Artifacts** to preview or download it. In Telegram, ask the assistant to send the file as an attachment.
- **Build on earlier work.** Piko can search conversation history and consult a shared wiki. Select an assistant’s avatar to edit its long-term memory or read its daily notes in reverse chronological order. Add skills and MCP tools or configure web search and extraction.

> Try it: “Every Friday at 5 pm, review this week’s notes, summarize open questions and save the report in `artifacts/weekly/`.”

## Screenshots

**Desktop web**

![Desktop web · Main chat and assistant sidebar](docs/screenshots/chat-web.png)

<p align="center">
  <img src="docs/screenshots/tasks-web.png" width="49%" alt="Desktop web · Tasks and their assistants" />
  <img src="docs/screenshots/artifacts-web.png" width="49%" alt="Desktop web · Artifact folders and files" />
</p>

**Mobile web**

<p align="center">
  <img src="docs/screenshots/chat.png" width="32%" alt="Mobile web · Main chat" />
  <img src="docs/screenshots/tasks.png" width="32%" alt="Mobile web · Tasks and their assistants" />
  <img src="docs/screenshots/artifacts.png" width="32%" alt="Mobile web · Artifact folders and files" />
</p>

*Screenshots use fictional data. Mobile views show the responsive web app, not native builds.*

## Run locally

**Upgrading an existing installation?** Stop Piko and [migrate the assistant directory](docs/guides/deployment.md#upgrading-an-existing-installation) before the first launch of this version.

You need Bun 1.4+ and Node.js. Install the backend and Expo / React Native dependencies from the repository root:

```bash
bun install --frozen-lockfile
bun install --cwd apps/mobile --frozen-lockfile
```

1. [Create your private configuration](docs/guides/configuration.md#before-the-first-launch). Set `PIKO_ACCESS_KEY` in `~/.piko/config/.env` **before starting**. Set up your model provider separately in `auth.json` or `models.json`. For local-only use, set `PIKO_HOST=127.0.0.1`.
2. Run `bun run dev:web` and open [Expo Web](http://localhost:8081). The API listens on `0.0.0.0:8787` by default.
3. Sign in with your Piko access key, not your provider key. Choose **Settings → Default model** and send your first message.

For a single-process build, see [Run from source](docs/guides/deployment.md). For development checks, run `bun run typecheck` and `bun run build:web`. The [documentation index](docs/README.en.md) links to setup, backups and feature references.

## Status and security

Piko is under active development; features and data formats may change. iOS and Android have not been comprehensively tested on devices, and there are no published mobile releases.

File and shell tools use the backend account's permissions, and the workspace is not a sandbox. HTTP does not encrypt credentials or content; use HTTPS or a trusted network for remote access.

Configuration, conversation data, attachments, and the default workspace live under `~/.piko`. Keep credentials private and [back up your data](docs/guides/storage.md).

## License

[MIT](LICENSE)
