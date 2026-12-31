import type { ConversationId } from "@earendil-works/pi-durable";
import type { AssistantRecord } from "./assistants";

export function assistantContacts(items: readonly AssistantRecord[]) {
  return items
    .filter(item => !item.deleting)
    .map(({ id, name, description, conversationId }) =>
      ({ id, name, description, conversationId: conversationId as ConversationId }));
}

type Contact = ReturnType<typeof assistantContacts>[number];
export function contactProfile({ id, name, description }: Contact) {
  return { id, name, description };
}
