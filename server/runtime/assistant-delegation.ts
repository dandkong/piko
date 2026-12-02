import { createHash } from "node:crypto";
import { defineExtension, defineTool, ROOT_CONVERSATION_ID, section } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { AssistantDefinitions } from "./assistants";
import type { DurableChatSession } from "./conversation-session";
import { ASSISTANT_DELEGATION_REQUEST_PREFIX } from "./input-origin";

export const ASSISTANT_DELEGATION_EXTENSION = "piko-assistant-delegation";
const MAX_TASK = 16_000;
const rules = "Delegate to the specified assistant when the user names one. Otherwise delegate only if the request clearly belongs to an assistant's ongoing responsibilities and is useful to keep in its conversation. Answer ordinary questions yourself. Use the listed ID and send the goal, necessary context, and constraints, not the entire conversation. A successful submission means accepted, not completed. The result stays in the assistant's conversation.";
const failed = (text: string) => ({ output: [{ type: "text" as const, text }], isError: true });

export function createAssistantDelegation(session: (id: string) => Promise<DurableChatSession>) {
  return defineExtension({
    name: ASSISTANT_DELEGATION_EXTENSION,
    sections: [section("available_assistants", async (input, context) => {
      if (input.conversationId !== ROOT_CONVERSATION_ID) return "";
      const directory = await input.read.snapshot(AssistantDefinitions, context);
      const items = (directory?.items ?? []).filter(item => !item.deleting)
        .map(({ id, name, description }) => ({ id, name, description }));
      if (!items.length) return "";
      return `${rules}\n${JSON.stringify(items).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")}`;
    })],
    tools: [defineTool({
      name: "delegate_to_assistant",
      replay: "unsafe",
      description: "Send work to a persistent assistant from available_assistants. Returns on acceptance; the result stays in that assistant's chat.",
      parameters: Type.Object({ assistantId: Type.String({ minLength: 1, maxLength: 80 }), task: Type.String({ minLength: 1, maxLength: MAX_TASK }) }, { additionalProperties: false }),
      execute: async (args, api, context) => {
        if (api.conversationId !== ROOT_CONVERSATION_ID) return failed("Only the main conversation can delegate to assistants.");
        if (!args.task.trim()) return failed("A task is required.");
        const key = createHash("sha256").update(JSON.stringify([api.conversationId, api.callId])).digest("hex");
        try {
          context.abortSignal?.throwIfAborted();
          const target = await session(args.assistantId);
          context.abortSignal?.throwIfAborted();
          await target.submitDelegation(args.task.trim(), ASSISTANT_DELEGATION_REQUEST_PREFIX + key);
          return { output: [{ type: "text" as const, text: JSON.stringify({ accepted: true, assistantId: args.assistantId }) }] };
        } catch (error) {
          return failed(error instanceof Error ? error.message : "Assistant delegation failed.");
        }
      },
    })],
  });
}
