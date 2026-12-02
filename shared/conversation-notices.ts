/** Ephemeral global UI invalidations. Reconnect starts with ready; no replay is promised. */
export type ConversationNotice =
  | { type: "ready" }
  | { type: "reply-completed"; conversationId: string | null; replyId: string }
  | { type: "side-chats-changed" }
  | { type: "assistants-changed" };

/** Unknown event kinds are ignored; malformed known events are protocol errors. */
export function decodeConversationNotice(value: unknown): ConversationNotice | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  switch (item.type) {
    case "ready": return { type: "ready" };
    case "side-chats-changed":
    case "assistants-changed": return { type: item.type };
    case "reply-completed":
      if ((item.conversationId === null || typeof item.conversationId === "string") && typeof item.replyId === "string" && /^[1-9][0-9]*$/.test(item.replyId))
        return { type: "reply-completed", conversationId: item.conversationId, replyId: item.replyId };
      throw new Error("Invalid conversation notice: reply-completed");
    default: return undefined;
  }
}
