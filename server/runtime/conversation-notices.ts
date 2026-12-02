import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { InboxDoc, LiveDoc, ROOT_CONVERSATION_ID, type ConversationId, type Harness, type InboxState, type LiveState } from "@earendil-works/pi-durable";
import { assistantKey } from "../../shared/assistants";
import type { ConversationNotice } from "../../shared/conversation-notices";
import { AssistantDefinitions, assistantSummary, type AssistantRecord } from "./assistants";
import { hasQueuedChatInput, readChatActivity } from "./chat-activity";
import { isChatReplyRequest } from "./chat-reply";
import { SideChatDoc, sideChats } from "./side-chats";

type List = "side-chats-changed" | "assistants-changed";
type NavState = { list: List; key: string; metadata: string; deleting?: boolean; running: boolean; queued: boolean };
const visible = (chat: NavState | undefined) => chat && `${chat.metadata}:${!chat.deleting && (chat.running || chat.queued)}`;
const sideState = (id: ConversationId, title: string, createdAt: number) => ({
  list: "side-chats-changed" as const, key: String(id), metadata: JSON.stringify([title, createdAt]),
});
const assistantState = (item: AssistantRecord) => ({
  list: "assistants-changed" as const, key: assistantKey(item.id), metadata: JSON.stringify(assistantSummary(item)), deleting: item.deleting,
});

/** Process-local fanout from committed facts, independent of UI observers. */
export class ConversationNotices {
  private listeners = new Set<(notice: ConversationNotice) => void>();
  private seenAnswers = new Set<string>();
  private chats = new Map<ConversationId, NavState>();
  private assistantIds = new Set<ConversationId>();
  private detach?: () => void;
  constructor(private harness: Harness) {}
  async start() {
    await this.harness.commit(async tx => {
      for (const side of await sideChats(tx)) {
        if (side.archivedAt !== null) continue;
        const id = Number(side.id) as ConversationId;
        this.chats.set(id, { ...sideState(id, side.title, side.createdAt), ...await readChatActivity(tx, id) });
      }
      for (const item of (await tx.doc(AssistantDefinitions)).items) {
        const id = item.conversationId as ConversationId;
        this.assistantIds.add(id);
        this.chats.set(id, { ...assistantState(item), ...(item.deleting ? { running: false, queued: false } : await readChatActivity(tx, id)) });
      }
    }, ctx);
    const observation = this.harness.observeCommits({
      advance: publication => {
        const before = new Map<ConversationId, { list: List; value: string | undefined }>();
        const touch = (id: ConversationId, list: List) => {
          if (!before.has(id)) before.set(id, { list, value: visible(this.chats.get(id)) });
        };
        const register = (id: ConversationId, metadata: Omit<NavState, "running" | "queued">) => {
          touch(id, metadata.list);
          const old = this.chats.get(id);
          this.chats.set(id, { ...metadata, running: old?.running ?? false, queued: old?.queued ?? false });
        };
        // Register metadata before processing activity in the same publication.
        for (const change of publication.changes) {
          if (change.type !== "document") continue;
          const id = change.conversationId;
          if (change.record.kind === AssistantDefinitions.definition.kind) {
            const items = change.kind === "change" ? change.value.items as AssistantRecord[] : [];
            const next = new Set<ConversationId>();
            for (const item of items) {
              const id = item.conversationId as ConversationId;
              next.add(id);
              register(id, assistantState(item));
            }
            for (const id of this.assistantIds) {
              if (next.has(id)) continue;
              touch(id, "assistants-changed");
              this.chats.delete(id);
            }
            this.assistantIds = next;
          } else if (id !== undefined && change.record.kind === SideChatDoc.definition.kind) {
            if (change.kind === "retire" || typeof change.value.archivedAt === "number") {
              if (this.chats.get(id)?.list !== "side-chats-changed") continue;
              touch(id, "side-chats-changed");
              this.chats.delete(id);
            } else if (typeof change.value.createdAt === "number" && change.value.createdAt && typeof change.value.title === "string") {
              register(id, sideState(id, change.value.title, change.value.createdAt));
            }
          }
        }
        const completed: { key: string | null; answer: string }[] = [];
        const changed = new Set<List>();
        for (const change of publication.changes) {
          if (change.type === "document" && change.kind === "change" && change.conversationId !== undefined) {
            const id = change.conversationId;
            const chat = this.chats.get(id);
            if (!chat) continue;
            if (change.record.kind === LiveDoc.definition.kind) {
              touch(id, chat.list);
              chat.running = !!(change.value as LiveState).run;
            } else if (change.record.kind === InboxDoc.definition.kind) {
              touch(id, chat.list);
              chat.queued = hasQueuedChatInput(change.value as InboxState);
            }
          } else if (change.type === "submission") {
            const input = change.value;
            if (input.type !== "input" || input.status !== "done" || !input.requestId || !isChatReplyRequest(input.requestId) || input.answer === undefined) continue;
            const chat = this.chats.get(input.conversationId);
            if (input.conversationId !== ROOT_CONVERSATION_ID && (!chat || chat.deleting)) continue;
            // Side-chat list snapshots also include the latest successful answer.
            if (chat?.list === "side-chats-changed") changed.add(chat.list);
            completed.push({ key: chat?.key ?? null, answer: String(input.answer) });
          }
        }
        for (const [id, { list, value }] of before) {
          if (value !== visible(this.chats.get(id))) changed.add(list);
        }
        for (const type of changed) this.publish({ type });
        for (const { key, answer } of completed) {
          const identity = `${key}:${answer}`;
          if (this.seenAnswers.has(identity)) continue;
          this.seenAnswers.add(identity);
          if (this.seenAnswers.size > 4096) this.seenAnswers.delete(this.seenAnswers.values().next().value!);
          this.publish({ type: "reply-completed", conversationId: key, replyId: answer });
        }
      },
      end: () => {},
    });
    this.detach = () => observation.detach();
  }
  subscribe(listener: (notice: ConversationNotice) => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private publish(notice: ConversationNotice) {
    for (const listener of this.listeners) { try { listener(notice); } catch {} }
  }
  close() { this.detach?.(); this.listeners.clear(); }
}
