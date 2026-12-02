import { defineDoc, type Tx } from "@earendil-works/pi-durable";

export type TelegramTopicScope = { botId: string; chatId: string };
export type TelegramTopicLink = TelegramTopicScope & {
  assistantId: string;
  // A reservation with no thread ID may already have created a remote topic.
  threadId?: number;
  syncedName?: string;
  deleting?: boolean;
  // Telegram rejected this destination or returned a different topic after a send.
  unavailable?: boolean;
};

const TelegramTopicLinks = defineDoc<{ items: TelegramTopicLink[] }>({
  kind: "piko.telegram-topics", version: 1, scope: "session",
  checkpointWhen: () => false, initial: () => ({ items: [] }),
});

export const telegramTopicLinks = (tx: Tx) => tx.doc(TelegramTopicLinks);
export const sameTopicScope = (a: TelegramTopicScope, b: TelegramTopicScope) => a.botId === b.botId && a.chatId === b.chatId;
