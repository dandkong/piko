import { defineDoc, type Tx } from "@earendil-works/pi-durable";

export const MAIN_TELEGRAM_TOPIC_NAME = "Piko";

export type TelegramTopicScope = { botId: string; chatId: string };
export type TelegramTopicLink = TelegramTopicScope & {
  conversationId: number;
  // A reservation with no thread ID may already have created a remote topic.
  threadId?: number;
  syncedName?: string;
  deleting?: boolean;
  // An unsafe destination without confirmed deletion is never rebuilt automatically.
  unavailable?: boolean;
};

const TelegramTopicLinks = defineDoc<{ items: TelegramTopicLink[] }>({
  kind: "piko.telegram-topics", version: 1, scope: "session",
  checkpointWhen: () => false, initial: () => ({ items: [] }),
});

export const telegramTopicLinks = (tx: Tx) => tx.doc(TelegramTopicLinks);
export const sameTopicScope = (a: TelegramTopicScope, b: TelegramTopicScope) => a.botId === b.botId && a.chatId === b.chatId;
