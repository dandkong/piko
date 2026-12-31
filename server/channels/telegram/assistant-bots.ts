import type { Bot } from "grammy";
import type { AttachmentStore } from "../../attachments/store";
import type { ConversationStores } from "../../chat/stores";
import { isValidTelegramUserId, type TelegramChannelConfig } from "../../config";
import { HttpError } from "../../http";
import { logWarn } from "../../logging";
import { SettingsValidationError, updateTelegramSettings } from "../../settings/configuration";
import { createTelegramBotClient, TelegramBot } from "./bot";
import { telegramErrorCode } from "./api";
import type { TelegramRuntime } from "./channel";

const tokenPattern = /^([1-9]\d*):[A-Za-z0-9_-]{20,}$/;
const botId = (token: string) => token.split(":", 1)[0];

/** Unified lifecycle manager for all assistant Bots (including main `id = 'piko'`). */
export class AssistantTelegramBots {
  private readonly usernames = new Map<string, string>();
  private readonly running = new Map<string, TelegramBot>();
  private readonly shutdown = new AbortController();
  private line: Promise<unknown> = Promise.resolve();
  private currentUserId: string;
  private started = false;

  constructor(
    config: TelegramChannelConfig,
    private readonly chats: ConversationStores,
    private readonly runtime: TelegramRuntime,
    private readonly attachments: AttachmentStore,
    private readonly onExitRequest: () => void,
    private readonly home: string,
    private readonly createBot = createTelegramBotClient,
  ) {
    this.currentUserId = config.userId;
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.line.then(work);
    this.line = next.catch(() => {});
    return next;
  }

  settings(): { userId: string } {
    return { userId: this.currentUserId };
  }

  username(id: string): string | undefined { return this.usernames.get(id); }

  setUserId(userId: string, previousUserId?: string): Promise<void> {
    return this.serialize(async () => {
      this.ensureRunning();
      if (previousUserId !== undefined && previousUserId !== this.currentUserId) {
        throw new HttpError("Telegram settings changed. Reload before saving.", 409);
      }
      if (typeof userId !== "string") throw new HttpError("Telegram 用户 ID 必须是文本。", 422);
      const nextUserId = userId.trim();
      if (nextUserId && !isValidTelegramUserId(nextUserId)) {
        throw new HttpError("Telegram 用户 ID 必须是正整数。", 422);
      }
      try {
        await updateTelegramSettings(this.home, nextUserId);
      } catch (error) {
        if (error instanceof SettingsValidationError) throw new HttpError(error.message, error.status);
        throw error;
      }
      if (nextUserId === this.currentUserId) {
        if (nextUserId && this.started) await this.launchAll(false);
        return;
      }
      await this.stopAll();
      this.currentUserId = nextUserId;
      if (this.currentUserId && !this.shutdown.signal.aborted) {
        await this.launchAll(true);
      }
    });
  }

  start(): Promise<void> {
    return this.serialize(async () => {
      this.started = true;
      await this.launchAll(false);
    });
  }

  private async launchAll(discardQueued: boolean): Promise<void> {
    if (!this.currentUserId || this.shutdown.signal.aborted) return;
    const used = new Set<string>();
    for (const { id, token } of await this.runtime.assistants.telegramBindings()) {
      const identity = botId(token);
      if (this.shutdown.signal.aborted) return;
      if (used.has(identity)) {
        logWarn("telegram.assistant.duplicate_binding", { assistantId: id });
        continue;
      }
      used.add(identity);
      this.launch(id, token, undefined, discardQueued);
    }
  }

  update<T>(id: string, value: unknown, save: (token?: string) => Promise<T>): Promise<T> {
    return this.serialize(async () => {
      this.ensureRunning();
      if (value === undefined) return save();
      if (typeof value !== "string") throw new HttpError("Telegram Bot Token 必须是文本。", 422);
      const token = value.trim();
      const bindings = await this.runtime.assistants.telegramBindings();
      const previous = bindings.find(binding => binding.id === id)?.token;
      if ((!token && !previous) || (token && previous === token && (!this.currentUserId || this.running.has(id)))) {
        return save();
      }
      let bot: Bot | undefined;
      if (token) {
        const candidate = tokenPattern.exec(token)?.[1];
        if (!candidate || token.length > 256) throw new HttpError("Telegram Bot Token 格式不正确。", 422);
        if (bindings.some(binding => binding.id !== id && botId(binding.token) === candidate))
          throw new HttpError("这个 Telegram Bot 已绑定到其他会话。", 409);
        bot = this.createBot(token);
        try {
          const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(8_000)]);
          await bot.init(signal as unknown as Parameters<Bot["init"]>[0]);
        } catch (error) {
          logWarn("telegram.assistant.validation_failed", { assistantId: id, telegramCode: telegramErrorCode(error) });
          throw new HttpError("无法验证 Telegram Bot Token，请检查 Token 和网络后重试。", 422);
        }
        if (String(bot.botInfo.id) !== candidate || !bot.botInfo.username) throw new HttpError("无法确认 Telegram Bot 身份。", 422);
        if (bot.botInfo.has_topics_enabled) throw new HttpError("请先在 BotFather 关闭这个 Bot 的话题模式。", 422);
      }
      this.ensureRunning();
      const result = await save(token);
      this.usernames.delete(id);
      if (bot?.botInfo.username) this.usernames.set(id, bot.botInfo.username);
      await this.stop(id);
      if (token && this.currentUserId && !this.shutdown.signal.aborted) {
        this.launch(id, token, bot, botId(previous ?? "") !== botId(token));
      }
      return result;
    });
  }

  remove(id: string, removeAssistant: () => Promise<void>): Promise<void> {
    return this.serialize(async () => {
      await removeAssistant();
      await this.stop(id);
      this.usernames.delete(id);
    });
  }

  private ensureRunning() {
    if (this.shutdown.signal.aborted) throw new HttpError("Piko 正在关闭。", 503);
  }

  private launch(id: string, token: string, bot?: Bot, discardQueued = false) {
    if (!this.currentUserId || this.running.has(id) || this.shutdown.signal.aborted) return;
    const worker = new TelegramBot(
      { token, userId: this.currentUserId },
      this.chats,
      this.runtime,
      this.attachments,
      this.onExitRequest,
      {
        id,
        discardQueued,
        onReady: username => {
          if (this.running.get(id) === worker) this.usernames.set(id, username);
        },
      },
      bot ?? this.createBot(token),
      () => {
        void this.serialize(async () => { if (this.running.get(id) === worker) await this.stop(id); })
          .catch(() => logWarn("telegram.assistant.cleanup_failed", { assistantId: id }));
      },
    );
    this.running.set(id, worker);
    void worker.start();
  }

  private async stop(id: string) {
    const worker = this.running.get(id);
    if (!worker) return;
    this.running.delete(id);
    worker.abortOutput();
    try { await worker.stopInput(); }
    catch (error) { logWarn("telegram.assistant.stop_failed", { assistantId: id, telegramCode: telegramErrorCode(error) }); }
    finally { await worker.close(); }
  }

  private async stopAll() {
    await Promise.allSettled([...this.running.keys()].map(id => this.stop(id)));
  }

  async close() {
    this.shutdown.abort();
    await this.line;
    await this.stopAll();
  }
}
