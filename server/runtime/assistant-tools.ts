import { ASSISTANT_MESSAGE_LIMIT, type createA2AClient } from "../channels/a2a/channel";
import { createHash } from "node:crypto";
import { AgentDoc, defineExtension, defineTool, ROOT_CONVERSATION_ID, section, type ConversationId, type ToolExecutionApi } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { ASSISTANT_DESCRIPTION_LIMIT, ASSISTANT_EMOJIS, ASSISTANT_INSTRUCTIONS_LIMIT, ASSISTANT_NAME_LIMIT } from "../../shared/assistants";
import { AssistantDefinitions, type Assistants } from "./assistants";
import { assistantContacts, contactProfile } from "./assistant-contacts";
import type { DurableChatSession } from "./conversation-session";
import { ASSISTANT_DELEGATION_REQUEST_PREFIX } from "./input-origin";

const rules = "Use assistant_send to contact Piko or another assistant when it helps. You can share context, ask a question, request work, or send an update or a result. Include only the necessary context. A send confirms acceptance, not completion. Incoming <assistant_message> blocks identify their sender; use that sender's ID if a reply would help. No reply or acknowledgment is required. Do not echo or forward messages without a reason.";
const failed = (text: string) => ({ output: [{ type: "text" as const, text }], isError: true });
const result = (value: unknown) => ({ output: [{ type: "text" as const, text: JSON.stringify(value) }] });
const assistantId = Type.String({ minLength: 1, maxLength: 80 });
const messageText = Type.String({ minLength: 1, maxLength: ASSISTANT_MESSAGE_LIMIT });
const name = Type.String({ minLength: 1, maxLength: ASSISTANT_NAME_LIMIT });
const description = Type.String({ maxLength: ASSISTANT_DESCRIPTION_LIMIT });
const instructions = Type.String({ maxLength: ASSISTANT_INSTRUCTIONS_LIMIT });
const emoji = Type.Union(ASSISTANT_EMOJIS.map(value => Type.Literal(value)));
const object = { additionalProperties: false } as const;

async function respond(operation: () => Promise<unknown>) {
  try { return result(await operation()); }
  catch (error) { return failed(error instanceof Error ? error.message : "Assistant operation failed."); }
}

function callKey(api: ToolExecutionApi) {
  return createHash("sha256").update(JSON.stringify([api.conversationId, api.callId])).digest("hex");
}

function requireSender(contacts: ReturnType<typeof assistantContacts>, id: ConversationId) {
  const sender = contacts.find(item => item.conversationId === id);
  if (!sender) throw new Error("Only Piko and active persistent assistants can use assistant communication tools.");
  return sender;
}

export function createAssistantTools(service: () => Assistants, session: (id: ConversationId) => Promise<DurableChatSession>, remote?: ReturnType<typeof createA2AClient>) {
  return defineExtension({
    name: "piko-assistant-tools",
    sections: [section("available_assistants", async (input, context) => {
      const contacts = assistantContacts((await input.read.snapshot(AssistantDefinitions, context))?.items ?? []);
      if (!contacts.some(item => item.conversationId === input.conversationId)) return undefined;
      const items = contacts.filter(item => item.conversationId !== input.conversationId).map(contactProfile);
      return `${rules}${remote ? " Call assistant_list to discover configured remote assistants. Remote messages use the same assistant_send tool; retry an unconfirmed delivery only deliberately using assistant_retry_send with its returned retryToken; do not send it as a new message." : ""}\n${JSON.stringify(items).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")}`;
    })],
    tools: [
      defineTool({
        name: "assistant_list", replay: "unsafe",
        description: "List other available assistants and their recipient IDs for assistant_send.",
        parameters: Type.Object({}, object),
        execute: (_args, api, context) => respond(async () => {
          const local = await api.commit(async tx => {
            const contacts = assistantContacts((await tx.doc(AssistantDefinitions)).items);
            requireSender(contacts, api.conversationId);
            return contacts.filter(item => item.conversationId !== api.conversationId).map(contactProfile);
          }, context);
          if (!remote) return local;
          const { contacts, unavailable } = await remote.discover(context.abortSignal);
          return { contacts: [...local, ...contacts], unavailablePeers: unavailable };
        }),
      }),
      defineTool({
        name: "assistant_get", replay: "unsafe",
        description: "Read an assistant's profile and, for a persistent assistant, its current instructions before editing. Main conversation only.",
        parameters: Type.Object({ assistantId }, object),
        execute: (args, api, context) => respond(() => api.commit(async tx => {
          const contacts = assistantContacts((await tx.doc(AssistantDefinitions)).items);
          const contact = contacts.find(item => item.id === args.assistantId);
          if (!contact) throw new Error("Assistant not found.");
          const profile = contactProfile(contact);
          if (contact.conversationId === ROOT_CONVERSATION_ID) return profile;
          return { ...profile, instructions: (await tx.doc(AgentDoc, contact.conversationId)).instructions ?? "" };
        }, context)),
      }),
      defineTool({
        name: "assistant_create", replay: "unsafe",
        description: "Create a persistent assistant when requested. Creates an empty conversation; use assistant_send separately to send a message.",
        parameters: Type.Object({ name, description, instructions, emoji: Type.Optional(emoji) }, object),
        execute: (draft, api, context) => respond(() => {
          context.abortSignal?.throwIfAborted();
          return service().create(callKey(api), draft);
        }),
      }),
      defineTool({
        name: "assistant_update", replay: "unsafe",
        description: "Update only the supplied settings of a persistent assistant, preserving its chat and memory. For instruction edits, read the full current instructions with assistant_get, then pass the full revised text. Use emoji=null to reset the avatar.",
        parameters: Type.Object({ assistantId, name: Type.Optional(name), description: Type.Optional(description),
          instructions: Type.Optional(instructions), emoji: Type.Optional(Type.Union([emoji, Type.Null()])) }, object),
        execute: ({ assistantId, ...patch }, _api, context) => respond(() => {
          context.abortSignal?.throwIfAborted();
          return service().patch(assistantId, patch);
        }),
      }),
      defineTool({
        name: "assistant_send", replay: "unsafe",
        description: "Send a new message to Piko or another assistant. Use the recipient ID, or reply to the sender ID from an incoming message. Acceptance does not mean a reply.",
        parameters: Type.Object({ to: assistantId, message: messageText }, object),
        execute: ({ to, message }, api, context) => respond(async () => {
          const text = message.trim();
          if (!text) throw new Error("A message is required.");
          context.abortSignal?.throwIfAborted();
          if (remote && to.startsWith("a2a:")) {
            const sender = await api.commit(async tx =>
              requireSender(assistantContacts((await tx.doc(AssistantDefinitions)).items), api.conversationId), context);
            return remote.send(to, contactProfile(sender), text, callKey(api), context.abortSignal);
          }
          const { sender, recipient } = await api.commit(async tx => {
            const contacts = assistantContacts((await tx.doc(AssistantDefinitions)).items);
            const sender = requireSender(contacts, api.conversationId);
            const recipient = contacts.find(item => item.id === to);
            if (!recipient) throw new Error("Recipient not found.");
            if (recipient.conversationId === sender.conversationId) throw new Error("Choose a recipient other than yourself.");
            return { sender, recipient };
          }, context);
          const target = await session(recipient.conversationId);
          context.abortSignal?.throwIfAborted();
          await target.submitAssistantMessage(text, ASSISTANT_DELEGATION_REQUEST_PREFIX + callKey(api), {
            channel: "delegation", fromConversationId: sender.conversationId, sender: { id: sender.id, name: sender.name },
          });
          return { accepted: true, to: recipient.id };
        }),
      }),
      ...(remote ? [defineTool({
        name: "assistant_retry_send", replay: "unsafe",
        description: "Deliberately retry an unconfirmed remote delivery only. Pass the exact recipient, text and retryToken from the original send. Never use for a new message.",
        parameters: Type.Object({ to: assistantId, message: messageText, retryToken: Type.String({ minLength: 66, maxLength: 193 }) }, object),
        execute: ({ to, message, retryToken }, api, context) => respond(async () => {
          const sender = await api.commit(async tx =>
            requireSender(assistantContacts((await tx.doc(AssistantDefinitions)).items), api.conversationId), context);
          return remote.retry(to, contactProfile(sender), message.trim(), retryToken, context.abortSignal);
        }),
      })] : []),
    ],
  });
}
