import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { Harness } from "@earendil-works/pi-durable";
import { AssistantDefinitions, type AssistantRecord } from "./assistants";
import { sameTopicScope, telegramTopicLinks, type TelegramTopicScope } from "./telegram-topic-doc";

type TopicUpdate = { kind: "created"; threadId: number; name: string } |
  { kind: "renamed"; threadId: number; name: string } |
  { kind: "unavailable" | "deleted"; threadId: number } |
  { kind: "rejected" };

/** Persistent reconciliation state; no Telegram API calls run on the Harness line. */
export class TelegramTopics {
  constructor(private readonly harness: Harness) {}

  snapshot(scope: TelegramTopicScope) {
    return this.harness.commit(async tx => ({
      assistants: (await tx.doc(AssistantDefinitions)).items.filter(item => !item.deleting).map(({ id, name, conversationId }) => ({ id, name, conversationId: String(conversationId) })),
      links: (await telegramTopicLinks(tx)).items.filter(link => sameTopicScope(link, scope)).map(link => ({ ...link })),
    }), ctx);
  }

  watch(listener: (assistantIds: ReadonlySet<string>) => void) {
    const observation = this.harness.observeCommits({
      advance: publication => {
        for (const change of publication.changes) {
          if (change.type !== "document" || change.record.kind !== AssistantDefinitions.definition.kind) continue;
          const items = change.kind === "change" ? change.value.items as AssistantRecord[] : [];
          listener(new Set(items.filter(item => !item.deleting).map(item => item.id)));
        }
      },
      end: () => {},
    });
    return () => observation.detach();
  }

  reserve(scope: TelegramTopicScope, assistantId: string) {
    return this.harness.commit(async tx => {
      if (!(await tx.doc(AssistantDefinitions)).items.some(item => item.id === assistantId && !item.deleting)) return false;
      const links = await telegramTopicLinks(tx);
      if (links.items.some(link => link.assistantId === assistantId && sameTopicScope(link, scope))) return false;
      links.items.push({ ...scope, assistantId });
      return true;
    }, ctx);
  }

  update(scope: TelegramTopicScope, assistantId: string, result: TopicUpdate) {
    return this.harness.commit(async tx => {
      const links = await telegramTopicLinks(tx);
      const index = links.items.findIndex(link => link.assistantId === assistantId && sameTopicScope(link, scope));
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
