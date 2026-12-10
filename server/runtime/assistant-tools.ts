import { createHash } from "node:crypto";
import { defineExtension, defineTool, ROOT_CONVERSATION_ID, section, type ToolExecutionApi } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { ASSISTANT_DESCRIPTION_LIMIT, ASSISTANT_EMOJIS, ASSISTANT_INSTRUCTIONS_LIMIT, ASSISTANT_NAME_LIMIT } from "../../shared/assistants";
import { AssistantDefinitions, type Assistants } from "./assistants";
import type { DurableChatSession } from "./conversation-session";
import { ASSISTANT_DELEGATION_REQUEST_PREFIX } from "./input-origin";

const rules = "Send work with assistant_send when the user names an assistant, or when the request clearly belongs to an assistant's ongoing responsibilities and is useful to keep in its conversation. Answer ordinary questions yourself. Use the listed ID and send the goal, necessary context, and constraints, not the entire conversation. An accepted task is not completed; its result stays in the target chat. Create or change assistant settings only when the user asks. If multiple assistants match, ask which one. A one-off request is not a settings change.";
const failed = (text: string) => ({ output: [{ type: "text" as const, text }], isError: true });
const result = (value: unknown) => ({ output: [{ type: "text" as const, text: JSON.stringify(value) }] });
const assistantId = Type.String({ minLength: 1, maxLength: 80 });
const name = Type.String({ minLength: 1, maxLength: ASSISTANT_NAME_LIMIT });
const description = Type.String({ maxLength: ASSISTANT_DESCRIPTION_LIMIT });
const instructions = Type.String({ maxLength: ASSISTANT_INSTRUCTIONS_LIMIT });
const emoji = Type.Union(ASSISTANT_EMOJIS.map(value => Type.Literal(value)));
const object = { additionalProperties: false } as const;

async function mainOnly(api: ToolExecutionApi, operation: () => Promise<unknown>) {
  if (api.conversationId !== ROOT_CONVERSATION_ID) return failed("Only the main conversation can manage or send work to assistants.");
  try { return result(await operation()); }
  catch (error) { return failed(error instanceof Error ? error.message : "Assistant operation failed."); }
}

function callKey(api: ToolExecutionApi) {
  return createHash("sha256").update(JSON.stringify([api.conversationId, api.callId])).digest("hex");
}

export function createAssistantTools(service: () => Assistants, session: (id: string) => Promise<DurableChatSession>) {
  return defineExtension({
    name: "piko-assistant-tools",
    sections: [section("available_assistants", async (input, context) => {
      if (input.conversationId !== ROOT_CONVERSATION_ID) return "";
      const directory = await input.read.snapshot(AssistantDefinitions, context);
      const items = (directory?.items ?? []).filter(item => !item.deleting)
        .map(({ id, name, description }) => ({ id, name, description }));
      return `${rules}\n${JSON.stringify(items).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")}`;
    })],
    tools: [
      defineTool({
        name: "assistant_list", replay: "unsafe",
        description: "List persistent assistants with their IDs, names, descriptions, avatars, and busy state. Does not return their instructions or chat history.",
        parameters: Type.Object({}, object),
        execute: (_args, api) => mainOnly(api, () => service().list()),
      }),
      defineTool({
        name: "assistant_get", replay: "unsafe",
        description: "Read a persistent assistant's settings, including its full instructions. Does not read its chat history.",
        parameters: Type.Object({ assistantId }, object),
        execute: ({ assistantId }, api) => mainOnly(api, () => service().detail(assistantId)),
      }),
      defineTool({
        name: "assistant_create", replay: "unsafe",
        description: "Create a persistent assistant when requested. Creates an empty conversation; use assistant_send separately to send work.",
        parameters: Type.Object({ name, description, instructions, emoji: Type.Optional(emoji) }, object),
        execute: (draft, api, context) => mainOnly(api, () => {
          context.abortSignal?.throwIfAborted();
          return service().create(callKey(api), draft);
        }),
      }),
      defineTool({
        name: "assistant_update", replay: "unsafe",
        description: "Update only the supplied settings of a persistent assistant, preserving its chat and memory. For instruction edits, read the full current instructions with assistant_get, then pass the full revised text. Use emoji=null to reset the avatar.",
        parameters: Type.Object({ assistantId, name: Type.Optional(name), description: Type.Optional(description),
          instructions: Type.Optional(instructions), emoji: Type.Optional(Type.Union([emoji, Type.Null()])) }, object),
        execute: ({ assistantId, ...patch }, api, context) => mainOnly(api, () => {
          context.abortSignal?.throwIfAborted();
          return service().patch(assistantId, patch);
        }),
      }),
      defineTool({
        name: "assistant_send", replay: "unsafe",
        description: "Send work to a persistent assistant from available_assistants. Returns on acceptance; the result stays in that assistant's chat.",
        parameters: Type.Object({ assistantId, task: Type.String({ minLength: 1, maxLength: 16_000 }) }, object),
        execute: (args, api, context) => mainOnly(api, async () => {
          if (!args.task.trim()) throw new Error("A task is required.");
          context.abortSignal?.throwIfAborted();
          const target = await session(args.assistantId);
          context.abortSignal?.throwIfAborted();
          await target.submitDelegation(args.task.trim(), ASSISTANT_DELEGATION_REQUEST_PREFIX + callKey(api), api.conversationId);
          return { accepted: true, assistantId: args.assistantId };
        }),
      }),
    ],
  });
}
