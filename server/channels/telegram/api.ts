import { Bot, GrammyError, InputFile } from "grammy";
import type { InputRichMessage } from "grammy/types";
import type { MessageAttachment } from "../../../shared/chat";
import type { AttachmentStore } from "../../attachments/store";

export type TelegramButton = { text: string; callbackData: string };
export type TelegramKeyboard = TelegramButton[][];
const markup = (buttons: TelegramKeyboard | undefined) => buttons === undefined ? {} :
  { reply_markup: { inline_keyboard: buttons.map(row => row.map(button => ({ text: button.text, callback_data: button.callbackData }))) } };

export interface TelegramTransport {
  send(chatId: string, text: string, rich: boolean, buttons?: TelegramKeyboard): Promise<string>;
  sendRich(chatId: string, content: InputRichMessage): Promise<string>;
  editRich(chatId: string, messageId: string, content: InputRichMessage): Promise<void>;
  sendFile(chatId: string, attachment: MessageAttachment): Promise<void>;
  sendWidget(chatId: string, html: string): Promise<void>;
  edit(chatId: string, messageId: string, text: string, rich: boolean, buttons?: TelegramKeyboard): Promise<void>;
  answerCallback(callbackId: string, text?: string, alert?: boolean): Promise<void>;
  remove(chatId: string, messageId: string): Promise<void>;
  typing(chatId: string): Promise<void>;
  /** Bytes of a photo or image document; the channel stores them and gives the model a path. */
  download(fileId: string): Promise<Uint8Array>;
}

/** A rejected API request did not publish a widget; network and server errors remain ambiguous. */
export function isDefiniteWidgetRejection(error: unknown): boolean {
  return error instanceof GrammyError && error.error_code >= 400 && error.error_code < 500 && error.error_code !== 429;
}

/** Only descriptions of known formatting failures permit fallback, never transport ambiguity. */
export function isFormatError(error: unknown): boolean {
  return error instanceof GrammyError && error.error_code === 400 &&
    /parse|entit|rich.{0,40}(unsupported|not supported)|method.{0,40}not found|message.{0,20}too long/i.test(error.description);
}

export class TelegramTopicMissingError extends Error {}

export function isMissingTopic(error: unknown): boolean {
  return error instanceof GrammyError && error.error_code === 400 &&
    /(?:message thread|topic) (?:not found|does not exist|was deleted)|(?:message_thread_not_found|topic_deleted)/i.test(error.description);
}

export function isDefiniteApiRejection(error: unknown): boolean {
  return error instanceof GrammyError && error.error_code >= 400 && error.error_code < 500;
}

export function isRichMenuError(error: unknown): boolean {
  return isFormatError(error) || error instanceof GrammyError && error.error_code === 400 && /rich|button/i.test(error.description);
}

export function telegramErrorCode(error: unknown): string {
  // SDK errors may include the token-bearing request URL or user content. Do not log them.
  if (error instanceof TelegramTopicMissingError) return "topic missing";
  return error instanceof GrammyError ? `API ${error.error_code}` : "network or local error";
}

function requireManagedTopic(threadId: number): void {
  if (!Number.isSafeInteger(threadId) || threadId < 1) throw new Error("Not a Telegram topic ID.");
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Telegram stopped.")); return; }
    const abort = () => { clearTimeout(timer); reject(new Error("Telegram stopped.")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function telegramRequest<T>(operation: () => Promise<T>, signal: AbortSignal,
  sleep: (ms: number, signal: AbortSignal) => Promise<void> = wait): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw new Error("Telegram stopped.");
    try { return await operation(); }
    catch (error) {
      if (signal.aborted || attempt >= 2) throw error;
      if (error instanceof GrammyError && error.error_code !== 429 && error.error_code < 500) throw error;
      const delay = error instanceof GrammyError && error.error_code === 429
        ? Math.max(1, error.parameters.retry_after ?? 1) * 1000 : 500 * 2 ** attempt;
      // Do not block the delivery worker indefinitely on a long platform cooldown.
      if (delay > 15_000) throw error;
      await sleep(delay, signal);
    }
  }
}

export class TelegramApi implements TelegramTransport {
  readonly controller = new AbortController();
  // grammY's Node typings use the abort-controller polyfill; Bun's signal implements the same runtime protocol.
  get signal() { return this.controller.signal as unknown as NonNullable<Parameters<Bot["api"]["getWebhookInfo"]>[0]>; }
  constructor(private readonly bot: Bot, private readonly sentAttachments: AttachmentStore) {}

  async createTopic(chatId: string, name: string): Promise<number> {
    // Creating a topic is non-idempotent; an ambiguous result must be reconciled by the operator.
    const topic = await this.bot.api.createForumTopic(chatId, name, {}, this.signal);
    requireManagedTopic(topic.message_thread_id);
    return topic.message_thread_id;
  }

  async renameTopic(chatId: string, threadId: number, name: string): Promise<void> {
    requireManagedTopic(threadId);
    try { await this.bot.api.editForumTopic(chatId, threadId, { name }, this.signal); }
    catch (error) {
      if (error instanceof GrammyError && error.error_code === 400 && /topic.not.modified|topic name is not modified/i.test(error.description)) return;
      throw error;
    }
  }

  async deleteTopic(chatId: string, threadId: number): Promise<void> {
    requireManagedTopic(threadId);
    await this.bot.api.deleteForumTopic(chatId, threadId, this.signal);
  }

  /** Wrap the existing renderer so even rich-text fallback and split replies retain the same address. */
  inTopic(threadId: number, unavailable: (confirmedMissing: boolean) => void, active: () => boolean = () => true, probe?: () => Promise<void>): TelegramTransport {
    requireManagedTopic(threadId);
    const options = { message_thread_id: threadId };
    let blocked: "missing" | "unsafe" | undefined;
    const requireActive = () => {
      if (blocked === "missing") throw new TelegramTopicMissingError();
      if (blocked || !active()) throw new Error("Telegram topic delivery is inactive.");
    };
    const block = (reason: "missing" | "unsafe") => {
      if (!blocked) { blocked = reason; unavailable(reason === "missing"); }
    };
    const scoped = async <T>(operation: () => Promise<T>): Promise<T> => {
      requireActive();
      try { return await operation(); }
      catch (error) {
        if (!isMissingTopic(error)) throw error;
        block("missing");
        throw new TelegramTopicMissingError();
      }
    };
    const edit = async (operation: () => Promise<void>) => scoped(async () => {
      try { await operation(); }
      catch (error) {
        if (!(error instanceof GrammyError && error.error_code === 400 && /message (?:to edit )?not found/i.test(error.description))) throw error;
        // A deleted message is not proof of a deleted topic. Only the topic API can confirm it here.
        await probe?.();
        throw error;
      }
    });
    const publish = async (chatId: string, send: () => Promise<{ message_id: number; message_thread_id?: number }>) => {
      const message = await scoped(send);
      if (message.message_thread_id !== threadId) {
        block("unsafe");
        // Some servers accept a deleted topic ID but return a message in General.
        try { await this.bot.api.deleteMessage(chatId, message.message_id, this.signal); } catch {}
        throw new Error("Telegram returned a message outside the requested topic.");
      }
      return String(message.message_id);
    };
    return {
      send: (chatId, text, rich, buttons) => publish(chatId, () => rich
        ? this.bot.api.sendRichMessage(chatId, { markdown: text }, { ...options, ...markup(buttons) }, this.signal)
        : this.bot.api.sendMessage(chatId, text, { ...options, ...markup(buttons), link_preview_options: { is_disabled: true } }, this.signal)),
      sendRich: (chatId, content) => publish(chatId, () => this.bot.api.sendRichMessage(chatId, content, options, this.signal)),
      sendFile: async (chatId, attachment) => {
        const bytes = await this.sentAttachments.readSnapshot(attachment.id);
        if (!bytes) throw new Error("Attachment is unavailable.");
        await publish(chatId, () => this.bot.api.sendDocument(chatId, new InputFile(bytes, attachment.name ?? "attachment"), options, this.signal));
      },
      sendWidget: async (chatId, html) => {
        await publish(chatId, () => this.bot.api.raw.sendWidget({ chat_id: chatId, html, ...options }, this.signal));
      },
      edit: (chatId, id, text, rich, buttons) => edit(() => this.edit(chatId, id, text, rich, buttons)),
      editRich: (chatId, id, content) => edit(() => this.editRich(chatId, id, content)),
      remove: (chatId, id) => this.remove(chatId, id),
      typing: chatId => scoped(async () => {
        await this.bot.api.sendChatAction(chatId, "typing", options, this.signal);
      }),
      answerCallback: (id, text, alert) => this.answerCallback(id, text, alert),
      download: id => this.download(id),
    };
  }

  async send(chatId: string, text: string, rich: boolean, buttons?: TelegramKeyboard): Promise<string> {
    const options = markup(buttons);
    const message = await telegramRequest<{ message_id: number }>(() => rich
      ? this.bot.api.sendRichMessage(chatId, { markdown: text }, options, this.signal)
      : this.bot.api.sendMessage(chatId, text, { ...options, link_preview_options: { is_disabled: true } }, this.signal), this.controller.signal);
    return String(message.message_id);
  }

  async sendRich(chatId: string, content: InputRichMessage): Promise<string> {
    const message = await telegramRequest(() => this.bot.api.sendRichMessage(chatId, content, {}, this.signal), this.controller.signal);
    return String(message.message_id);
  }

  async editRich(chatId: string, messageId: string, content: InputRichMessage): Promise<void> {
    try {
      await telegramRequest(() => this.bot.api.editMessageText(chatId, Number(messageId), content,
        { reply_markup: { inline_keyboard: [] } }, this.signal), this.controller.signal);
    } catch (error) {
      if (error instanceof GrammyError && error.error_code === 400 && /message is not modified/i.test(error.description)) return;
      throw error;
    }
  }

  async sendFile(chatId: string, attachment: MessageAttachment): Promise<void> {
    const bytes = await this.sentAttachments.readSnapshot(attachment.id);
    if (!bytes) throw new Error("Attachment is unavailable.");
    // Non-idempotent: a timeout can mean Telegram already accepted the upload. Do not retry.
    await this.bot.api.sendDocument(chatId, new InputFile(bytes, attachment.name ?? "attachment"), {}, this.signal);
  }

  async sendWidget(chatId: string, html: string): Promise<void> {
    // Widget publication is non-idempotent: a timeout may mean it was already delivered.
    await this.bot.api.raw.sendWidget({ chat_id: chatId, html }, this.signal);
  }

  async edit(chatId: string, messageId: string, text: string, rich: boolean, buttons?: TelegramKeyboard): Promise<void> {
    try {
      await telegramRequest(() => this.bot.api.editMessageText(chatId, Number(messageId), rich ? { markdown: text } : text,
        { link_preview_options: { is_disabled: true }, ...markup(buttons) }, this.signal), this.controller.signal);
    } catch (error) {
      if (error instanceof GrammyError && error.error_code === 400 && /message is not modified/i.test(error.description)) return;
      throw error;
    }
  }

  async answerCallback(callbackId: string, text?: string, alert = false): Promise<void> {
    await telegramRequest(() => this.bot.api.answerCallbackQuery(callbackId, { text, show_alert: alert }, this.signal), this.controller.signal);
  }

  async remove(chatId: string, messageId: string): Promise<void> {
    await telegramRequest(() => this.bot.api.deleteMessage(chatId, Number(messageId), this.signal), this.controller.signal);
  }

  async typing(chatId: string): Promise<void> {
    await this.bot.api.sendChatAction(chatId, "typing", {}, this.signal);
  }

  async download(fileId: string): Promise<Uint8Array> {
    const file = await telegramRequest(() => this.bot.api.getFile(fileId, this.signal), this.controller.signal);
    if (!file.file_path) throw new Error("Telegram did not return a file path.");
    const response = await fetch(`https://api.telegram.org/file/bot${this.bot.token}/${file.file_path}`, { signal: this.controller.signal });
    if (!response.ok) throw new Error(`Telegram file download failed (${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
  }
}
