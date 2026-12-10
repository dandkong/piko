import { Bot } from "grammy";
import type { AttachmentStore } from "../../attachments/store";
import type { ConversationStores } from "../../chat/stores";
import type { PikoConfig } from "../../config";
import { HttpError } from "../../http";
import { logWarn } from "../../logging";
import type { AppRuntime } from "../../runtime/types";
import { TelegramBot } from "./bot";
import { telegramErrorCode } from "./api";

const tokenPattern = /^([1-9]\d*):[A-Za-z0-9_-]{20,}$/;
const botId = (token: string) => token.split(":", 1)[0];

/** The main Bot is configured separately; assistant Bot polling failures never stop the backend. */
export class AssistantTelegramBots {
  private readonly usernames = new Map<string, string>();
  private readonly running = new Map<string, TelegramBot>();
  private readonly shutdown = new AbortController();
  private line: Promise<unknown> = Promise.resolve();

  constructor(private readonly config: PikoConfig["channels"]["telegram"],
    private readonly chats: ConversationStores, private readonly runtime: AppRuntime, private readonly attachments: AttachmentStore,
    private readonly onExitRequest: () => void,
    private readonly createBot = (token: string) => new Bot(token, { client: { timeoutSeconds: 6 } })) {}

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.line.then(work);
    this.line = next.catch(() => {});
    return next;
  }

  username(id: string): string | undefined { return this.usernames.get(id); }

  start(): Promise<void> {
    return this.serialize(async () => {
      if (!this.config.enabled || this.shutdown.signal.aborted) return;
      const used = new Set([botId(this.config.token)]);
      for (const { id, token } of await this.runtime.assistants.telegramBindings()) {
        const identity = botId(token);
        if (this.shutdown.signal.aborted) return;
        if (used.has(identity)) {
          logWarn("telegram.assistant.duplicate_binding", { assistantId: id });
          continue;
        }
        used.add(identity);
        this.launch(id, token);
      }
    });
  }

  update<T>(id: string, value: unknown, save: (token?: string) => Promise<T>): Promise<T> {
    return this.serialize(async () => {
      this.ensureRunning();
      if (value === undefined) return save();
      if (typeof value !== "string") throw new HttpError("Telegram Bot Token 必须是文本。", 422);
      const token = value.trim();
      const bindings = await this.runtime.assistants.telegramBindings();
      const previous = bindings.find(binding => binding.id === id)?.token;
      if ((!token && !previous) || (token && previous === token && this.running.has(id))) return save();
      let bot: Bot | undefined;
      if (token) {
        if (!this.config.enabled) throw new HttpError("请先在后端启用 Telegram 私聊并配置允许的用户。", 409);
        const candidate = tokenPattern.exec(token)?.[1];
        if (!candidate || token.length > 256) throw new HttpError("Telegram Bot Token 格式不正确。", 422);
        if (botId(this.config.token) === candidate || bindings.some(binding => binding.id !== id && botId(binding.token) === candidate))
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
      if (token && !this.shutdown.signal.aborted) this.launch(id, token, bot, botId(previous ?? "") !== botId(token));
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
    if (!this.config.enabled || this.running.has(id)) return;
    const worker = new TelegramBot({ token, userId: this.config.userId }, this.chats, this.runtime,
      this.attachments, this.onExitRequest, bot ?? this.createBot(token), () => {
        void this.serialize(async () => { if (this.running.get(id) === worker) await this.stop(id); })
          .catch(() => logWarn("telegram.assistant.cleanup_failed", { assistantId: id }));
      }, { id, discardQueued, onReady: username => {
        if (this.running.get(id) === worker) this.usernames.set(id, username);
      } });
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

  async close() {
    this.shutdown.abort();
    await this.line;
    await Promise.all([...this.running.keys()].map(id => this.stop(id)));
  }
}
