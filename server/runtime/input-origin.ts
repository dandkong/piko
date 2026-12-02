import { defineDocFamily, ROOT_CONVERSATION_ID, type ConversationId, type Tx } from "@earendil-works/pi-durable";
import type { InputSource } from "./types";

export const BACKGROUND_REPORT_REQUEST_PREFIX = "piko:subagent-report:";
export const ASSISTANT_DELEGATION_REQUEST_PREFIX = "piko:assistant-delegation:";
export const ASSISTANT_DELEGATION_PROMPT_PREFIX = "Piko delegation:\n";

/** Only the runtime can submit a request in this reserved namespace. */
export function assistantDelegationInput(requestId?: string): boolean {
  return requestId?.startsWith(ASSISTANT_DELEGATION_REQUEST_PREFIX) === true;
}

export function visibleInputText(text: string, requestId?: string): string {
  return assistantDelegationInput(requestId) && text.startsWith(ASSISTANT_DELEGATION_PROMPT_PREFIX)
    ? text.slice(ASSISTANT_DELEGATION_PROMPT_PREFIX.length) : text;
}

// Provenance and control metadata only; native submissions/tasks remain the execution authority.
export const InputOrigin = defineDocFamily<{ registered: boolean; internal: boolean; source: InputSource; child?: ConversationId }, null>({
  kind: "piko.input-origin", version: 1, scope: "conversation", history: "latest", fork: "initial", family: true,
  checkpointWhen: () => false,
  initial: () => ({ registered: false, internal: false, source: { channel: "app" } }),
});
export async function registerInput(tx: Tx, requestId: string, source: InputSource, internal = false, child?: ConversationId, conversationId = ROOT_CONVERSATION_ID) {
  const origin = await tx.doc(InputOrigin, conversationId, requestId, null);
  if (origin.registered) {
    if (origin.internal !== internal) throw new Error("Input identity belongs to a different source.");
    return;
  }
  origin.registered = true; origin.internal = internal; origin.source = source; if (child !== undefined) origin.child = child;
}
export async function internalInput(tx: Tx, requestId?: string, conversationId = ROOT_CONVERSATION_ID) {
  return !!requestId && (await tx.doc(InputOrigin, conversationId, requestId, null)).internal;
}

