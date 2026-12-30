import { MAIN_ASSISTANT } from "../../shared/assistants";
import { ROOT_CONVERSATION_ID, type ConversationId } from "@earendil-works/pi-durable";
import type { AssistantRecord } from "./assistants";

const piko = {
  id: MAIN_ASSISTANT.id,
  name: MAIN_ASSISTANT.name,
  description: "Main chat assistant. Messages sent here go to the main conversation.",
  conversationId: ROOT_CONVERSATION_ID,
};

export function assistantContacts(items: readonly AssistantRecord[]) {
  return [piko, ...items.filter(item => !item.deleting).map(({ id, name, description, conversationId }) =>
    ({ id, name, description, conversationId: conversationId as ConversationId }))];
}

type Contact = ReturnType<typeof assistantContacts>[number];
export function contactProfile({ id, name, description }: Contact) {
  return { id, name, description };
}
