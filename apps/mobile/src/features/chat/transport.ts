import { consumeSse } from "../../../../../shared/sse";
import type { ChatSendMode, StreamEvent } from "../../../../../shared/chat";
import { ApiError, LocalApiError, RequestTimeoutError } from "../../api/errors";
import { observeStream, waitForRetry, type StreamTransport } from "../../api/stream";
export class HttpStreamError extends ApiError {}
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
