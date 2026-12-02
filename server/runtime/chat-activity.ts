import { InboxDoc, LiveDoc, type ConversationId, type InboxState, type Tx } from "@earendil-works/pi-durable";

export const hasQueuedChatInput = (inbox: InboxState) => inbox.items.some(item => item.mode !== "write");

export async function readChatActivity(tx: Tx, id: ConversationId) {
  return {
    running: !!(await tx.doc(LiveDoc, id)).run,
    queued: hasQueuedChatInput(await tx.doc(InboxDoc, id)),
  };
}
