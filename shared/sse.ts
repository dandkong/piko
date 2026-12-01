import type { StreamEvent } from "./chat";
import { decodeConversationEvent } from "./conversation-events";

export function encodeSse(event: object): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/** SSE framing only; each stream supplies its own event decoder. */
export function consumeSse(buffer: string, flush?: boolean): { events: StreamEvent[]; remainder: string };
export function consumeSse<T>(buffer: string, flush: boolean, decode: (value: unknown) => T | undefined): { events: T[]; remainder: string };
export function consumeSse(buffer: string, flush = false, decode: (value: unknown) => unknown = decodeConversationEvent) {
  const blocks = buffer.replace(/\r\n/g, "\n").split("\n\n");
  const remainder = flush ? "" : (blocks.pop() ?? "");
  const events: unknown[] = [];
  for (const block of blocks) {
    const data = block.split("\n").filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).replace(/^ /, "")).join("\n");
    if (!data) continue;
    const event = decode(JSON.parse(data));
    if (event) events.push(event);
  }
  return { events, remainder };
}
