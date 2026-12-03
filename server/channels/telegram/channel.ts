import type { ConversationStore } from "../../chat/conversations";
import { CompactionExecutionError, ModelConfigurationError, RuntimeBusyError, type AppRuntime } from "../../runtime/types";
import { normalizeMessage } from "../../chat/input";
import { MAX_ATTACHMENTS } from "../../../shared/chat";
import type { AttachmentStore } from "../../attachments/store";
import type { TelegramTopicSync, TopicRoute } from "./topics";
import { telegramErrorCode, type TelegramTransport } from "./api";
import { withTelegramQuote } from "./quote";
import { TelegramReply, TELEGRAM_STREAM_INTERVAL_MS } from "./output";
import { TelegramConversationOutput } from "./conversation-output";
import { TelegramMenus, TelegramMenuError, type TelegramCallback } from "./menus";
import { TelegramSubagentMenus } from "./subagent-menu";
import { TelegramSkillMenus } from "./skills-menu";
import { TelegramTaskMenus } from "./task-menu";
import { TelegramPostMenus } from "./post-menu";
import { UNLINKED_TOPIC, USE_PIKO_TOPIC, WELCOME, busyMessage, formatHelp, formatRecent, formatStatus } from "./command-format";
import { logWarn } from "../../logging";
export { TELEGRAM_COMMANDS } from "./command-format";

export type TelegramMessage = {
  chatId: string; messageId: string; actorId: string; chatType: string; text?: string; replyText?: string;
  /** Photos and image documents; the channel downloads them into the shared attachment store. */
  attachments?: { fileId: string; name?: string; mime?: string }[];
  threadId?: number; business?: boolean;
};

export type TelegramRuntime = Pick<AppRuntime,
  "posts" | "tasks" | "subagents" | "skill" | "isModelReady" | "settings" | "describe" | "configure" | "compact" | "assistants">;

type Menus = {
  menus: TelegramMenus; subagentMenus: TelegramSubagentMenus; skillMenus: TelegramSkillMenus;
  taskMenus: TelegramTaskMenus; postMenus: TelegramPostMenus;
};
/** Address of one command or reply: the ordinary private chat, or a topic linked to a conversation. */
type Source = { store: ConversationStore; api: TelegramTransport; topic?: TopicRoute };

export class TelegramChannel {
  private accepting = true;
  private notificationChatId?: string;
  private readonly outputReady?: Promise<void>;
  private unsubscribeOutput?: () => void;
  private readonly output?: TelegramConversationOutput;
  private readonly tasks = new Set<Promise<void>>();
  private readonly mainMenus: Menus;
  // Menus are bound to an address so their buttons edit the message where they were opened.
  private readonly topicMenus = new Map<number, Menus>();
  constructor(private readonly identity: { botId: string; username: string; userId: string },
    private readonly conversations: ConversationStore, private readonly runtime: TelegramRuntime,
    private readonly api: TelegramTransport, private readonly store: AttachmentStore,
    private readonly intervalMs = TELEGRAM_STREAM_INTERVAL_MS,
    private readonly onExitRequest?: () => void,
    private readonly topics?: Pick<TelegramTopicSync, "route" | "unlinked">) {
    this.mainMenus = this.createMenus(conversations, api);
    if (!topics) {
      const output = this.output = new TelegramConversationOutput(api, identity.userId, intervalMs, () => !!this.notificationChatId);
      this.outputReady = conversations.observeRuntime(event => output.accept(event))
        .then(unsubscribe => { if (this.accepting) this.unsubscribeOutput = unsubscribe; else unsubscribe(); });
      this.track(this.outputReady);
    }
  }

  private createMenus(store: ConversationStore, api: TelegramTransport, conversationId?: string, assistantId?: string): Menus {
    return {
      menus: new TelegramMenus(store, assistantId ? {
        describe: () => this.runtime.assistants.describe(assistantId),
        configure: selection => this.runtime.configure(selection), settings: () => this.runtime.settings(),
      } : this.runtime, api, assistantId ? {
        read: () => this.runtime.assistants.modelSettings(assistantId),
        save: patch => this.runtime.assistants.saveModelSettings(assistantId, patch),
      } : undefined),
      // Background work belongs to the conversation whose menu opened it.
      subagentMenus: new TelegramSubagentMenus({ subagents: () => this.runtime.subagents(conversationId) }, api),
      skillMenus: new TelegramSkillMenus(this.runtime, api),
      taskMenus: new TelegramTaskMenus(this.runtime, api),
      postMenus: new TelegramPostMenus(() => this.runtime.posts(), api),
    };
  }

  private menusFor(topic?: TopicRoute): Menus {
    if (!topic) return this.mainMenus;
    let value = this.topicMenus.get(topic.threadId);
    if (!value) {
      value = this.createMenus(topic.store, topic.api, String(topic.conversationId), topic.assistantId);
      this.topicMenus.set(topic.threadId, value);
      if (this.topicMenus.size > 32) this.topicMenus.delete(this.topicMenus.keys().next().value!);
    }
    return value;
  }

  handleCallback(callback: TelegramCallback): void {
    if (!this.accepting || callback.actorId !== this.identity.userId || callback.chatType !== "private" ||
      callback.chatId !== this.identity.userId || callback.business) return;
    const threadId = callback.threadId;
    const topic = threadId === undefined ? undefined : this.topics?.route(threadId);
    if (!topic && (this.topics || threadId !== undefined)) {
      if (this.topics) this.track(this.api.answerCallback(callback.callbackId,
        threadId === undefined ? USE_PIKO_TOPIC : UNLINKED_TOPIC, false));
      return;
    }
    const { menus, subagentMenus, skillMenus, taskMenus, postMenus } = this.menusFor(topic);
    this.notificationChatId = callback.chatId;
    if (callback.data.startsWith("s:")) {
      this.track(subagentMenus.handle(callback));
    } else if (callback.data.startsWith("k:")) {
      this.track(skillMenus.handle(callback));
    } else if (callback.data.startsWith("t:")) {
      this.track(taskMenus.handle(callback));
    } else if (callback.data.startsWith("o:")) {
      this.track(postMenus.handle(callback));
    } else {
      this.track(menus.handle(callback).catch(async error => {
        if (!(error instanceof TelegramMenuError)) throw error;
        await (topic?.api ?? this.api).answerCallback(callback.callbackId, error.message, false);
      }));
    }
  }

  async handle(message: TelegramMessage): Promise<void> {
    if (!this.accepting || message.actorId !== this.identity.userId || message.chatId !== this.identity.userId ||
      message.chatType !== "private" || message.business) return;
    const threadId = message.threadId;
    let topic: TopicRoute | undefined;
    if (threadId !== undefined) {
      if (!this.topics || !Number.isSafeInteger(threadId) || threadId < 1) return;
      topic = this.topics.route(threadId);
      if (!topic) {
        this.track(this.topics.unlinked(threadId));
        return;
      }
    } else if (this.topics) {
      this.feedback(message, USE_PIKO_TOPIC);
      return;
    } else this.notificationChatId = message.chatId;
    const store = topic?.store ?? this.conversations;
    const output = topic?.output ?? this.output;
    const feedback = (text: string) => this.feedback(message, text, topic?.api);
    const text = message.text?.trim() ?? "";
    const incoming = message.attachments ?? [];
    if (!text && !incoming.length) { feedback("Please send a text or a file."); return; }
    if (text.startsWith("/")) {
      const match = /^\/([a-zA-Z_]+)(?:@([\w]+))?(?:\s.*)?$/.exec(text);
      if (!match || match[2] && match[2].toLowerCase() !== this.identity.username.toLowerCase()) {
        feedback("Unknown command. Use /help to see what's available."); return;
      }
      // Stop admission/control is awaited; network presentation is always independent.
      if (match[1].toLowerCase() === "stop") {
        let cancelSuppression: (() => void) | undefined;
        try {
          if (!topic) await this.outputReady;
          cancelSuppression = output?.suppressStopNotice();
          const stopped = await store.stop(`telegram:${this.identity.botId}:${message.chatId}:${message.messageId}:stop`);
          if (!stopped) cancelSuppression?.();
          feedback(stopped ? "Stopped." : "Nothing to stop.");
        } catch {
          cancelSuppression?.();
          feedback("Couldn't stop. Try again.");
        }
      } else this.track(this.command(message, match[1].toLowerCase(), { store, api: topic?.api ?? this.api, topic }));
      return;
    }
    try {
      if (!topic?.assistantId && !(await this.runtime.isModelReady())) {
        const settings = await this.runtime.settings();
        if (!settings.mainModel)
          feedback("尚未选择默认模型。请先发送 /models 选择模型，再重新发送消息。");
        else
          feedback("当前默认模型不可用，请检查部署中的模型目录和凭据后重试。");
        return;
      }
    } catch {
      feedback("暂时无法确认默认模型状态，请稍后重试。");
      return;
    }
    const paths: string[] = [];
    if (incoming.length) {
      try {
        for (const item of incoming.slice(0, MAX_ATTACHMENTS)) paths.push((await this.store.save({
          bytes: await this.api.download(item.fileId), name: item.name, mime: item.mime })).path);
      } catch { feedback("Couldn't read that file. Send it again under 20 MB."); return; }
    }
    let prompt: string;
    try {
      const normalized = normalizeMessage(text, paths.length > 0);
      prompt = normalizeMessage(withTelegramQuote(normalized, message.replyText), paths.length > 0);
    } catch {
      feedback("Send a text message or supported attachment.");
      return;
    }
    try {
      if (!topic) await this.outputReady;
      if (topic && this.topics?.route(topic.threadId) !== topic) return;
      await store.submit(prompt, `telegram:${this.identity.botId}:${message.chatId}:${message.messageId}`, { channel: "telegram", botId: this.identity.botId, chatId: message.chatId, ...(topic && { threadId: topic.threadId }) }, paths);
    } catch (error) {
      if (error instanceof RuntimeBusyError) { feedback("Piko is busy with maintenance. Wait for it to finish, then resend your message."); return; }
      if (error instanceof ModelConfigurationError) {
        feedback(error.message.startsWith("尚未选择模型")
          ? "尚未选择模型。请先发送 /models 选择模型，再重新发送消息。"
          : error.message);
        return;
      }
      throw error;
    }
  }

  private async command(message: TelegramMessage, command: string, source: Source): Promise<void> {
    try { await this.executeCommand(message, command, source); }
    catch (error) {
      // Once admitted, the native lifecycle observer owns completion, cancellation and failure notices.
      if (error instanceof CompactionExecutionError) return;
      if (!(error instanceof RuntimeBusyError))
        logWarn("telegram.command.failed", {
          command,
          telegramCode: telegramErrorCode(error),
        });
      await new TelegramReply(source.api, message.chatId, "plain").update(error instanceof RuntimeBusyError
        ? busyMessage("compact")
        : command === "compact"
          ? "Couldn't confirm the compaction result. Your chat history is preserved. Check /status before retrying /compact."
          : `Couldn't open /${command}. Try again; if it keeps failing, check the Piko service.`, true);
    }
  }

  /** Global commands act everywhere; conversation commands act on the source conversation only. */
  private async executeCommand(message: TelegramMessage, command: string, source: Source): Promise<void> {
    const { store, api, topic } = source;
    const menus = this.menusFor(topic);
    let text: string;
    if (command === "exit" && this.onExitRequest) {
      await new TelegramReply(api, message.chatId, "plain").update(
        "Exiting Piko. Automatic restart depends on your configuration.", true);
      this.onExitRequest();
      return;
    }
    if (command === "start") text = WELCOME;
    else if (command === "help") text = formatHelp();
    else if (command === "status") {
      // Same fields in every entry; only the conversation behind the snapshot differs.
      const [snapshot, description, settings] = await Promise.all([
        store.snapshot(), topic?.assistantId ? this.runtime.assistants.describe(topic.assistantId) : this.runtime.describe(), this.runtime.settings(),
      ]);
      if (topic?.assistantId && !snapshot.busy) {
        const chosen = await this.runtime.assistants.modelSettings(topic.assistantId);
        description.selection = chosen.effective ?? undefined;
      }
      text = formatStatus(snapshot, description, settings);
    } else if (command === "models" || command === "thinking") {
      await menus.menus.open(message, command); return;
    } else if (command === "subagent") {
      await menus.subagentMenus.open(message); return;
    } else if (command === "task") {
      await menus.taskMenus.open(message); return;
    } else if (command === "posts") {
      await menus.postMenus.open(message); return;
    } else if (command === "skills") {
      await menus.skillMenus.open(message); return;
    } else if (command === "compact") {
      if (!topic) await this.outputReady;
      const snapshot = await store.snapshot();
      if (snapshot.compactions?.length) text = "Compaction is already running. Wait for it to finish; /stop cancels foreground work.";
      else {
        if (snapshot.busy) throw new RuntimeBusyError();
        await store.changeRuntime(() => topic?.assistantId
          ? this.runtime.assistants.compact(topic.assistantId)
          : this.runtime.compact());
        return; // All lifecycle feedback comes from the runtime subscription, not this command.
      }
    } else if (command === "recent") {
      text = formatRecent((await store.snapshot({ limit: 50 })).messages);
    } else text = "Unknown command. Use /help to see what's available.";
    await new TelegramReply(api, message.chatId, "plain").update(text, true);
  }

  private feedback(message: TelegramMessage, text: string, api = this.api): void {
    this.track(new TelegramReply(api, message.chatId, "plain").update(text, true));
  }

  private track(promise: Promise<void>): void {
    const task = promise.catch(error => logWarn("telegram.delivery.failed", {
      telegramCode: telegramErrorCode(error),
    }));
    this.tasks.add(task);
    void task.then(() => this.tasks.delete(task));
  }

  stopAccepting(): void { this.accepting = false; this.unsubscribeOutput?.(); }

  async drain(timeoutMs = 3000): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([Promise.all([...this.tasks, this.output?.close(timeoutMs)]), new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); })]); }
    finally { clearTimeout(timer); }
  }
}
