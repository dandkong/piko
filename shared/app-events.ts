export const APP_EVENTS_PATH = "/api/app/events";

/** Lightweight application events, separate from any individual conversation stream. */
export type AppEvent =
  | { type: "reply-completed"; conversationId: string | null; replyId: string }
  | { type: "side-chats-changed" }
  | { type: "assistants-changed" }
  | { type: "models-changed" };

/** Reconnect starts with ready; application events are not replayed. */
export type AppStreamEvent = AppEvent | { type: "ready" };

/** Unknown event kinds are ignored; malformed known events are protocol errors. */
export function decodeAppStreamEvent(value: unknown): AppStreamEvent | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  switch (item.type) {
    case "ready": return { type: "ready" };
    case "models-changed":
    case "side-chats-changed":
    case "assistants-changed": return { type: item.type };
    case "reply-completed":
      if ((item.conversationId === null || typeof item.conversationId === "string") && typeof item.replyId === "string" && /^[1-9][0-9]*$/.test(item.replyId))
        return { type: "reply-completed", conversationId: item.conversationId, replyId: item.replyId };
      throw new Error("Invalid app event: reply-completed");
    default: return undefined;
  }
}
