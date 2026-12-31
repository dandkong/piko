# Run Piko from source

English | [中文](deployment.zh-CN.md)

Piko is an early development project. This guide covers manual source-based operation, not a production deployment or a native app release.

## Requirements

- Bun 1.4 or later and Node.js for Expo CLI.
- A working shell for the assistant's file and command tools.
- A model provider and credentials; see [Configuration](configuration.md).

## First launch

Before starting either Web mode, [set the access key and model credentials](configuration.md#before-the-first-launch). The backend will not start without `PIKO_ACCESS_KEY`. Install both sets of dependencies from the repository root:

```bash
bun install --frozen-lockfile
bun install --cwd apps/mobile --frozen-lockfile
```

Choose **one** of the following modes.

## Upgrading an existing installation

Skip this step for a fresh install. Stop the old backend and [back up](storage.md) the entire data directory and any external workspace. Install the new dependencies, then run these commands from the repository root with the same environment as the old backend. Replace the example path with your absolute Piko home:

```bash
bun run migrate:assistants --home /absolute/path/to/.piko
bun run migrate:assistants --home /absolute/path/to/.piko --apply
```

The first command checks a disposable copy. The second backs up the affected SQLite files and `config/piko.json`, adds `piko` to the existing assistant directory, and renames `agent.profiles.main` to `agent.profiles.default`. Existing conversations, tasks and memory stay in place. The script imports the old enabled main bot from `PIKO_TELEGRAM_BOT_TOKEN` only if no explicit binding or unlink supersedes it. The app no longer reads that variable. After verifying the upgrade, remove the old value from your environment yourself.

If interrupted, repeat the check and apply before starting Piko. To roll back, stop Piko and restore the complete pre-upgrade backup before running the old version.

## Development Web

```bash
bun run dev:web
```

Expo Web is available at `http://localhost:8081`; the API listens on `0.0.0.0:8787` by default. Sign in with the access key, then select **Settings → Default model** before sending a message.

## Source-built Web

```bash
bun run build:web
bun run start
```

Open `http://127.0.0.1:8787`. Stop the foreground process with Ctrl+C. The backend serves the existing Web export; rebuild it after frontend changes. Do not run another backend against the same state directory.

## Security

The backend requires a single-user access key and checks browser origins. Shell and file tools run with the backend user's permissions, and the workspace is not a sandbox. The default bind covers all IPv4 interfaces; use `PIKO_HOST=127.0.0.1` to restrict it to loopback. Use HTTPS or a trusted network for remote access. See [configuration](configuration.md) and [storage and backups](storage.md).

Android and iOS builds and devices are not comprehensively tested. No Docker deployment or installable releases are currently provided.
