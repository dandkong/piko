import { ApiError } from "./errors";

export function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
  });
}
export type StreamTransport = { fetch: (path: string, init?: RequestInit) => Promise<Response>; wait?: typeof waitForRetry };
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
      if (!response.ok) throw new ApiError("无法接收实时更新。", response.status);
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
      throw new Error("实时连接已断开。");
    } catch {
      if (options.signal.aborted) return;
      options.onReconnecting?.(true);
    } finally { clearTimeout(watchdog!); controller.abort(); await reader?.cancel().catch(() => {}); options.signal.removeEventListener("abort", abort); }
    try { await wait(Math.min(10000, 500 * 2 ** Math.min(failures++, 5)), options.signal); } catch { return; }
  }
}
