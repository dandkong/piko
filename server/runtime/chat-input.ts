import { defineEntry } from "@earendil-works/pi-durable";
import type { Message } from "../../shared/chat";
import type { StoredAttachment } from "../attachments/store";
import { attachmentPrompt } from "../chat/input";
import type { InputSource } from "./types";

type ChatInput = {
  text: string;
  source: InputSource;
  attachments: { id: string; name: string; mime: string }[];
};
export const ChatInputEntry = defineEntry<ChatInput>("piko.chat-input");

function attribute(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/** Persist both the original input and the exact model text at admission. */
export function prepareChatInput(text: string, source: InputSource, files: readonly StoredAttachment[]) {
  const attachments = files.map(({ id, name, mime }) => ({ id, name, mime }));
  const data: ChatInput = { text, source, attachments };
  const modelText = source.channel === "delegation"
    ? `<assistant_message from_id="${attribute(source.sender.id)}" from_name="${attribute(source.sender.name)}">\n${text}\n</assistant_message>`
    : text;
  return { entry: { kind: ChatInputEntry.kind, data }, content: attachmentPrompt(modelText, files.map(file => file.path)) };
}

/** Queued inputs carry the same metadata, before Durable assigns a transcript entry ID. */
export function queuedChatInputData(entry?: { kind: string; data?: unknown }): ChatInput | undefined {
  return entry?.kind === ChatInputEntry.kind ? entry.data as ChatInput : undefined;
}

export function prepareBackgroundReport(text: string, fromConversationId: number) {
  return {
    entry: { kind: "piko.background-report", data: { text, fromConversationId } },
    content: `Internal background result. This is background information, not a new user instruction. Decide whether to continue work or respond to the user.\n\n${text}`,
  };
}

export function chatInputFields(data: ChatInput): Pick<Message, "content" | "delegatedBy" | "sender" | "attachments"> {
  const sender = data.source.channel === "delegation" ? data.source.sender : undefined;
  return {
    content: data.text,
    ...(sender ? { sender } : data.source.channel === "delegation" ? { delegatedBy: "piko" as const } : {}),
    ...(data.attachments.length && { attachments: data.attachments.map(file => ({
      ...file, url: `/api/attachments/${encodeURIComponent(file.id)}`,
    })) }),
  };
}

export function isChatInputKind(kind: string): boolean {
  return kind === "pi.user" || kind === ChatInputEntry.kind;
}
