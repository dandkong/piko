import { consumeSse } from "../../../../../shared/sse";
import type { ChatSendMode, StreamEvent } from "../../../../../shared/chat";
import { ApiError, LocalApiError, RequestTimeoutError } from "../../api/errors";
export class HttpStreamError extends ApiError {}
export function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
  });
}
type StreamTransport = { fetch: (path: string, init?: RequestInit) => Promise<Response>; wait?: typeof waitForRetry };
type StreamOptions<T> = { signal: AbortSignal; onEvent: (event: T) => void | boolean; onReconnecting?: (value: boolean) => void };

/** An observer reconnects with a fresh subscription, never by replaying inputs. */
export async function observeStream<T>(options: StreamOptions<T>, transport: StreamTransport, path: string,
  parse: (buffer: string) => { events: T[]; remainder: string }, onMissing?: () => void) {
  let failures = 0;
  const wait = transport.wait ?? waitForRetry;
  while (!options.signal.aborted) {
    const controller = new AbortController(); const abort = () => controller.abort();
    options.signal.addEventListener("abort", abort, { once: true });
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let watchdog: ReturnType<typeof setTimeout>;
    const touch = () => { clearTimeout(watchdog); watchdog = setTimeout(abort, 30000); };
    try {
      touch();
      const response = await transport.fetch(path, { signal: controller.signal });
      if (response.status === 404 && onMissing) { onMissing(); return; }
      if (!response.ok) throw new HttpStreamError("无法接收对话内容。", response.status);
      if (!response.body) throw new Error("流式响应不可用。");
      reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
      while (!options.signal.aborted) {
        const chunk = await reader.read(); if (chunk.done) break; touch();
        if (options.signal.aborted || controller.signal.aborted) break;
        options.onReconnecting?.(false); failures = 0;
        buffer += decoder.decode(chunk.value, { stream: true });
        const parsed = parse(buffer); buffer = parsed.remainder;
        for (const event of parsed.events) if (options.onEvent(event) === false) return;
      }
      if (options.signal.aborted) return;
      throw new Error("对话连接已断开。");
    } catch {
      if (options.signal.aborted) return;
      options.onReconnecting?.(true);
    } finally { clearTimeout(watchdog!); controller.abort(); await reader?.cancel().catch(() => {}); options.signal.removeEventListener("abort", abort); }
    try { await wait(Math.min(10000, 500 * 2 ** Math.min(failures++, 5)), options.signal); } catch { return; }
  }
}

export function observeConversation(options: { signal: AbortSignal; onEvent: (event: StreamEvent) => void; onReconnecting: (value: boolean) => void },
  transport: StreamTransport, path = "/api/chat") {
  return observeStream<StreamEvent>({ ...options, onEvent: event => {
    options.onEvent(event);
    return event.type !== "deleted";
  } }, transport, `${path}/events`, consumeSse,
  path.startsWith("/api/side-chats/") ? () => options.onEvent({ type: "deleted" }) : undefined);
}
/** Unknown acknowledgements retry the same request; a new ID is only for a new user action. */
export async function submitMessage(message: string, requestId: string, signal: AbortSignal,
  transport: { fetch: (path: string, init?: RequestInit) => Promise<Response>; wait?: typeof waitForRetry },
  attachmentIds?: string[], path = "/api/chat", mode: ChatSendMode = "steer") {
  const body = JSON.stringify({ requestId, message, ...(attachmentIds?.length && { attachmentIds }), ...(mode === "followUp" && { whenBusy: mode }) });
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController(); const abort = () => controller.abort();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort(); }, 10000); signal.addEventListener("abort", abort, { once: true });
    try {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const response = await transport.fetch(path, { method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" }, body });
      let result;
      try { result = await response.json(); }
      catch { throw new LocalApiError("api.sendUnconfirmed", response.status >= 400 ? response.status : 502); }
      if (!response.ok) throw typeof result.error === "string" ? new HttpStreamError(result.error, response.status, result.code)
        : new LocalApiError("api.sendFailed", response.status, result.code);
      return result;
    } catch (error) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (error instanceof ApiError && error.status < 500 || attempt >= 2)
        throw timedOut ? new RequestTimeoutError() : error;
    } finally { clearTimeout(timer); signal.removeEventListener("abort", abort); }
    await (transport.wait ?? waitForRetry)(500 * 2 ** attempt, signal);
  }
}
