import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { ROOT_CONVERSATION_ID, type Harness } from "@earendil-works/pi-durable";
import { AssistantDefinitions, type AssistantRecord } from "./assistants";
import { MAIN_TELEGRAM_TOPIC_NAME, sameTopicScope, telegramTopicLinks, type TelegramTopicScope } from "./telegram-topic-doc";

type TopicUpdate = { kind: "created"; threadId: number; name: string } |
  { kind: "renamed"; threadId: number; name: string } |
  { kind: "unavailable" | "deleted"; threadId: number } |
  { kind: "rejected" };

export type TelegramTopicConversation = { conversationId: number; name: string } & (
  { kind: "main" } | { kind: "assistant"; assistantId: string }
);

// Provisioning policy, separate from the topic-to-conversation binding itself.
function topicConversations(assistants: readonly AssistantRecord[]): TelegramTopicConversation[] {
  return [
    { conversationId: Number(ROOT_CONVERSATION_ID), name: MAIN_TELEGRAM_TOPIC_NAME, kind: "main" },
    ...assistants.filter(item => !item.deleting).map(({ id, name, conversationId }) => ({ kind: "assistant" as const, assistantId: id, name, conversationId })),
  ];
}

/** Persistent reconciliation state; no Telegram API calls run on the Harness line. */
export class TelegramTopics {
  constructor(private readonly harness: Harness) {}

  snapshot(scope: TelegramTopicScope) {
    return this.harness.commit(async tx => {
      const links = (await telegramTopicLinks(tx)).items.filter(link => sameTopicScope(link, scope));
      if (links.some(link => !Number.isSafeInteger(link.conversationId) || link.conversationId < 1))
        throw new Error("Telegram topic bindings require valid conversation IDs.");
      return {
        conversations: topicConversations((await tx.doc(AssistantDefinitions)).items),
        links: links.map(link => ({ ...link })),
      };
    }, ctx);
  }

  watch(listener: (conversationIds: ReadonlySet<number>) => void) {
    const observation = this.harness.observeCommits({
      advance: publication => {
        for (const change of publication.changes) {
          if (change.type !== "document" || change.record.kind !== AssistantDefinitions.definition.kind) continue;
          const items = change.kind === "change" ? change.value.items as AssistantRecord[] : [];
          listener(new Set(topicConversations(items).map(item => item.conversationId)));
        }
      },
      end: () => {},
    });
    return () => observation.detach();
  }

  reserve(scope: TelegramTopicScope, conversationId: number) {
    return this.harness.commit(async tx => {
      if (!topicConversations((await tx.doc(AssistantDefinitions)).items).some(item => item.conversationId === conversationId)) return false;
      const links = await telegramTopicLinks(tx);
      if (links.items.some(link => link.conversationId === conversationId && sameTopicScope(link, scope))) return false;
      links.items.push({ ...scope, conversationId });
      return true;
    }, ctx);
  }

  update(scope: TelegramTopicScope, conversationId: number, result: TopicUpdate) {
    return this.harness.commit(async tx => {
      const links = await telegramTopicLinks(tx);
      const index = links.items.findIndex(link => link.conversationId === conversationId && sameTopicScope(link, scope));
      const link = links.items[index];
      if (!link) return;
      if (result.kind === "created") {
        if (link.threadId !== undefined) return;
        link.threadId = result.threadId;
        link.syncedName = result.name;
      } else if (result.kind === "rejected") {
        if (link.threadId === undefined) links.items.splice(index, 1);
      } else if (link.threadId === result.threadId) {
        if (result.kind === "deleted") links.items.splice(index, 1);
        else if (result.kind === "unavailable") link.unavailable = true;
        else if (result.kind === "renamed") link.syncedName = result.name;
      }
    }, ctx);
  }
}

export type TelegramTopicState = Pick<TelegramTopics, "snapshot" | "watch" | "reserve" | "update">;
