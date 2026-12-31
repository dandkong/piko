import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { createSession, defineDoc, ROOT_CONVERSATION_ID, type ConversationId } from "@earendil-works/pi-durable";
import { MAIN_ASSISTANT } from "../shared/assistants";
import { isValidTelegramUserId, parseApplicationSettings } from "../server/config";
import { readConfigEnvironment, readJsonValue } from "../server/config/files";
import { acquireBackendLock } from "../server/domain/backend-lock";
import { createMainAssistantRecord, type AssistantRecord, validateAssistantDraft } from "../server/runtime/assistants";
import { AgentResources } from "../server/runtime/agents/resources";
import { openRuntimeStorage, STORAGE_FILE } from "../server/runtime/storage";
import { atomicWrite } from "../server/settings/configuration";

// Only this offline command knows about the old directory and configuration.
type PreviousMain = Partial<Omit<AssistantRecord, "id" | "conversationId" | "deleting">> & { telegramBotConfigured?: boolean };
const Directory = defineDoc<{ main?: PreviousMain; items: AssistantRecord[] }>({
  kind: "piko.assistants", version: 1, scope: "session", initial: () => ({ items: [] }), checkpointWhen: () => true,
});
class MigrationError extends Error {}
function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new MigrationError(reason);
}
function object(value: unknown): asserts value is Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value), "Unexpected configuration or directory format.");
}

function planConfig(path: string) {
  const file = readJsonValue(path, {});
  object(file);
  const { agent, channels } = file;
  let changed = false;
  let importBot = false;
  if (agent !== undefined) {
    object(agent);
    if (agent.profiles !== undefined) {
      const profiles = agent.profiles;
      object(profiles);
      if ("main" in profiles) {
        check(!("default" in profiles), "Both main and default profiles exist. Resolve the conflict first.");
        profiles.default = profiles.main;
        delete profiles.main;
        changed = true;
      }
    }
  }
  if (channels !== undefined) {
    object(channels);
    const tg = channels.telegram;
    if (tg !== undefined) {
      object(tg);
      for (const key of ["enabled", "legacy"]) {
        check(!(key in tg) || typeof tg[key] === "boolean", "Invalid Telegram flags.");
      }
      importBot = tg.enabled === true || tg.legacy === true;
      if (tg.enabled === false) delete tg.userId; // May be an example ID; never activate a disabled channel.
      if (tg.enabled === true) check(tg.userId, "Enabled Telegram configuration is missing its user ID.");
      if ("enabled" in tg || "legacy" in tg) {
        delete tg.enabled;
        delete tg.legacy;
        changed = true;
      }
    }
  }
  const { userId } = parseApplicationSettings(file).channels.telegram;
  check(userId === undefined || isValidTelegramUserId(userId.trim()), "Invalid Telegram user ID.");
  return { importBot, content: changed ? JSON.stringify(file, null, 2) + "\n" : undefined };
}

function newRecord(main: PreviousMain | undefined, home: string, importBot: boolean) {
  const record = createMainAssistantRecord();
  if (main !== undefined) {
    object(main);
    check(Object.keys(main).every(k => ["name", "description", "avatarId", "model", "thinking", "telegramBotToken", "telegramBotConfigured"].includes(k)),
      "Unknown legacy main assistant fields. Refusing to drop data.");
    const { telegramBotConfigured, ...fields } = main;
    check(telegramBotConfigured === undefined || typeof telegramBotConfigured === "boolean", "Invalid Telegram binding marker.");
    Object.assign(record, fields);
  }
  validateAssistantDraft({ ...record, instructions: "" });
  // An explicit unlink in the intermediate release takes priority over an old environment value.
  if (importBot && !main?.telegramBotConfigured && !record.telegramBotToken) {
    const token = readConfigEnvironment(home).PIKO_TELEGRAM_BOT_TOKEN?.trim();
    check(token, "Missing legacy main Bot credential. Run with the previous backend environment or resolve the old Telegram configuration first.");
    record.telegramBotToken = token;
  }
  return record;
}

/** Work directly with Durable documents. No Harness, scheduler, model or bot is started. */
async function migrateDirectory(dir: string, home: string, importBot: boolean) {
  const { storage, database } = await openRuntimeStorage(dir);
  const session = createSession(storage);
  try {
    check(await storage.conversation(ROOT_CONVERSATION_ID, ctx), "Missing root conversation.");
    const current = await session.snapshot(Directory, ctx);
    check(current || await session.snapshot(AgentResources, ROOT_CONVERSATION_ID, ctx), "Not a recognized Piko database.");
    const items = current ? current.items : [];
    check(Array.isArray(items), "Invalid assistant list.");
    const ids = new Set<string>(), conversations = new Set<number>(), bots = new Set<string>();
    const root = items.find(item => item.id === MAIN_ASSISTANT.id);
    check(!root || !current?.main, "Both main assistant formats exist. Resolve the conflict first.");
    const primary = root ?? newRecord(current?.main, home, importBot);
    check(primary.conversationId === ROOT_CONVERSATION_ID && !primary.deleting, "Invalid main assistant ownership.");
    for (const item of root ? items : [primary, ...items]) {
      check(!ids.has(item.id) && !conversations.has(item.conversationId), "Duplicate assistant or conversation.");
      ids.add(item.id);
      conversations.add(item.conversationId);
      check(Number.isSafeInteger(item.conversationId) && item.conversationId > 0 && typeof item.id === "string" && item.id,
        "Invalid assistant identity.");
      check(item.deleting || await storage.conversation(item.conversationId as ConversationId, ctx), "Missing assistant conversation.");
      if (item.telegramBotToken !== undefined) {
        const id = /^([1-9]\d*):[A-Za-z0-9_-]{20,}$/.exec(item.telegramBotToken)?.[1];
        check(id && item.telegramBotToken.length <= 256, "Invalid Bot credential format.");
        check(!bots.has(id), "The same Telegram Bot is bound more than once.");
        bots.add(id);
      }
    }
    if (!root) {
      await session.commit(async tx => {
        const directory = await tx.doc(Directory);
        delete directory.main;
        directory.items.unshift(primary);
      }, ctx);
    }
    const result = await database.all<{ quick_check: string }>("PRAGMA quick_check");
    check(result.length === 1 && result[0]?.quick_check === "ok", "SQLite integrity check failed.");
    return { changed: !root, importToken: !root && importBot && !current?.main?.telegramBotConfigured && !current?.main?.telegramBotToken };
  } finally { await session.close(ctx); }
}

function copyFile(source: string, dest: string) {
  check(lstatSync(source).isFile(), "Expected a regular file, not a symlink.");
  mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
  copyFileSync(source, dest);
  chmodSync(dest, 0o600);
}
function copyDatabase(from: string, to: string) {
  for (const suffix of ["", "-wal", "-shm"]) {
    const name = STORAGE_FILE + suffix;
    if (!suffix || existsSync(join(from, name))) copyFile(join(from, name), join(to, name));
  }
}
async function run() {
  const { values } = parseArgs({ options: { home: { type: "string" }, apply: { type: "boolean" }, help: { type: "boolean" } } });
  if (values.help) {
    console.log("Stop Piko, then run: bun run migrate:assistants --home <absolute PIKO_HOME> [--apply]\nWithout --apply, test on a temporary copy only. PIKO_HOME can be used instead of --home.");
    return;
  }
  const target = values.home ?? process.env.PIKO_HOME;
  check(target && isAbsolute(target), "Specify an absolute --home path or set PIKO_HOME. See --help.");
  const home = resolve(target), state = join(home, "state"), dir = join(state, "durable"), config = join(home, "config", "piko.json");
  check(existsSync(config) && existsSync(join(dir, STORAGE_FILE)), "Expected an existing Piko home with config/piko.json and state/durable/session.sqlite.");
  for (const folder of [home, dirname(config), state, dir]) check(lstatSync(folder).isDirectory(), "Expected regular Piko directories.");
  check(!existsSync(join(state, "backend.lock")), "Backend lock present. Stop Piko and check the lock before migrating.");
  check(lstatSync(config).isFile(), "Expected config/piko.json to be a regular file.");
  const release = values.apply ? acquireBackendLock(state) : undefined;
  try {
    console.log(`Piko home: ${home}`);
    const original = readFileSync(config);
    const plan = planConfig(config);
    // SQLite open can perform recovery. Even the dry run uses a private, disposable copy.
    const temp = mkdtempSync(join(tmpdir(), "piko-check-"));
    let result;
    try {
      copyDatabase(dir, temp);
      result = await migrateDirectory(temp, home, plan.importBot);
    } finally { rmSync(temp, { recursive: true, force: true }); }
    if (!result.changed && !plan.content) { console.log("Already migrated. No changes."); return; }
    console.log(`Assistant directory: ${result.changed ? "upgrade" : "unchanged"}; configuration: ${plan.content ? "upgrade" : "unchanged"}; import legacy main Bot: ${result.importToken ? "yes" : "no"}.`);
    if (!values.apply) { console.log("Dry run passed. No source changes. Use --apply to migrate."); return; }
    check(original.equals(readFileSync(config)), "Configuration changed during migration.");
    const backup = mkdtempSync(join(home, "backup-before-assistants-"));
    copyDatabase(dir, join(backup, "state", "durable"));
    copyFile(config, join(backup, "config", "piko.json"));
    console.log(`Backup of affected files: ${backup}`);
    // DB first. If interrupted before the JSON rename, the existing root record wins on retry.
    if (result.changed) await migrateDirectory(dir, home, plan.importBot);
    if (plan.content) {
      check(original.equals(readFileSync(config)), "Configuration changed. Recheck before retrying.");
      atomicWrite(config, plan.content);
    }
    console.log("Migration complete. Keep the backup private. No .env file was edited.");
  } finally { release?.(); }
}
run().catch(error => {
  // Never print SDK errors or malformed JSON: either may include credentials.
  console.error(error instanceof MigrationError ? error.message : "Migration failed. Check the home path, permissions, configuration and SQLite format. Do not start Piko until the check passes.");
  process.exitCode = 1;
});
