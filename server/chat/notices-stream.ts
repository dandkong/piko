import type { ConversationNotice } from "../../shared/conversation-notices";

export function noticesStream(request: Request, subscribe: (listener: (notice: ConversationNotice) => void) => () => void): Response {
  let cleanup = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      let unsubscribe: (() => void) | undefined;
      const close = () => { if (closed) return; closed = true; unsubscribe?.(); clearInterval(heartbeat); request.signal.removeEventListener("abort", close); try { controller.close(); } catch {} };
      const send = (value: string) => { if (closed) return; if ((controller.desiredSize ?? 0) <= 0) { close(); return; } try { controller.enqueue(encoder.encode(value)); } catch { close(); } };
      const heartbeat = setInterval(() => send(": heartbeat\n\n"), 15000);
      cleanup = close;
      request.signal.addEventListener("abort", close, { once: true });
      if (request.signal.aborted) { close(); return; }
      unsubscribe = subscribe(notice => send(`data: ${JSON.stringify(notice)}\n\n`));
      send(`data: ${JSON.stringify({ type: "ready" })}\n\n`);
    },
    cancel() { cleanup(); },
  }, { highWaterMark: 256 * 1024, size: chunk => chunk?.byteLength ?? 0 });
  return new Response(body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
