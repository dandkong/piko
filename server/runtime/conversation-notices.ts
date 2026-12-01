import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { InboxDoc, LiveDoc, ROOT_CONVERSATION_ID, type ConversationId, type Harness, type InboxState, type LiveState } from "@earendil-works/pi-durable";
import type { ConversationNotice } from "../../shared/conversation-notices";
import { internalInput } from "./input-origin";
import { SideChatDoc } from "./side-chats";
import type { SideChats } from "./side-chat-service";
import { logWarn } from "../logging";

type SideState = { title: string; createdAt: number; archivedAt: number | null; running: boolean; queued: boolean; latest: string | null };
const visible = (side: SideState | undefined) => side && side.createdAt && side.archivedAt === null
  ? JSON.stringify([side.title, side.createdAt, side.running || side.queued, side.latest]) : "";
const queued = (inbox: InboxState) => inbox.items.some(item => item.mode !== "write");

/** Process-local fanout from committed facts, independent of UI observers. */
export class ConversationNotices {
  private listeners = new Set<(notice: ConversationNotice) => void>();
  // Bounded recent answer identities, shared by all sessions and subscribers.
  private seenAnswers = new Set<string>();
  private sidesById = new Map<string, SideState>();
  private detach?: () => void;
  private line: Promise<void> = Promise.resolve();
  constructor(private harness: Harness, private sides: SideChats) {}
  async start() {
    const sides = await this.sides.list();
    await this.harness.commit(async tx => {
      for (const side of sides) {
        const id = Number(side.id) as ConversationId;
        const live = await tx.doc(LiveDoc, id);
        const inbox = await tx.doc(InboxDoc, id);
        this.sidesById.set(side.id, { title: side.title, createdAt: side.createdAt, archivedAt: null,
          running: !!live.run, queued: queued(inbox), latest: side.latestReplyId ?? null });
      }
    }, ctx);
    const observation = this.harness.observeCommits({
      advance: publication => {
        const before = new Map<string, string>();
        const touch = (id: string) => { if (!before.has(id)) before.set(id, visible(this.sidesById.get(id))); };
        // Register metadata first: a create can include the initial live/inbox in
        // the same publication, whose change order is unspecified.
        for (const change of publication.changes) {
          if (change.type !== "document" || change.record.kind !== SideChatDoc.definition.kind || change.conversationId === undefined) continue;
          const id = String(change.conversationId);
          touch(id);
          if (change.kind === "retire") { this.sidesById.delete(id); continue; }
          const value = change.value;
          if (typeof value.createdAt !== "number" || !value.createdAt || typeof value.title !== "string") continue;
          const old = this.sidesById.get(id);
          this.sidesById.set(id, { title: value.title, createdAt: value.createdAt,
            archivedAt: typeof value.archivedAt === "number" ? value.archivedAt : null,
            running: old?.running ?? false, queued: old?.queued ?? false, latest: old?.latest ?? null });
        }
        const completed: { id: ConversationId; requestId: string; answer: string }[] = [];
        for (const change of publication.changes) {
          if (change.type === "document" && change.kind === "change" && change.conversationId !== undefined) {
            const id = String(change.conversationId);
            const side = this.sidesById.get(id);
            if (!side) continue;
            if (change.record.kind === LiveDoc.definition.kind) {
              const running = !!(change.value as LiveState).run;
              if (running !== side.running) { touch(id); side.running = running; }
            } else if (change.record.kind === InboxDoc.definition.kind) {
              const hasQueued = queued(change.value as InboxState);
              if (hasQueued !== side.queued) { touch(id); side.queued = hasQueued; }
            }
          } else if (change.type === "submission") {
            const input = change.value;
            if (input.type !== "input" || input.status !== "done" || !input.requestId || input.answer === undefined) continue;
            const id = String(input.conversationId);
            const side = this.sidesById.get(id);
            if (input.conversationId !== ROOT_CONVERSATION_ID && (!side || side.archivedAt !== null)) continue;
            const answer = String(input.answer);
            if (side && !input.requestId.startsWith("piko:") && (side.latest === null || BigInt(answer) > BigInt(side.latest))) {
              touch(id); side.latest = answer;
            }
            completed.push({ id: input.conversationId, requestId: input.requestId, answer });
          }
        }
        if ([...before].some(([id, value]) => value !== visible(this.sidesById.get(id))))
          this.publish({ type: "side-chats-changed" });
        if (!completed.length) return;
        // Transactions must not run inside a synchronous Durable observer.
        this.line = this.line.then(async () => {
          for (const input of completed) {
            const id = String(input.id);
            const key = `${id}:${input.answer}`;
            if (this.seenAnswers.has(key)) continue;
            if (await this.harness.commit(tx => internalInput(tx, input.requestId, input.id), ctx)) continue;
            this.seenAnswers.add(key);
            if (this.seenAnswers.size > 4096) this.seenAnswers.delete(this.seenAnswers.values().next().value!);
            this.publish({ type: "reply-completed", conversationId: input.id === ROOT_CONVERSATION_ID ? null : id, replyId: input.answer });
          }
        }).catch(() => logWarn("conversation.notices.failed"));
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
  async close() { this.detach?.(); await this.line; this.listeners.clear(); }
}
