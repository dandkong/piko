import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { consumeSse } from "../../../../shared/sse";
import { APP_EVENTS_PATH, decodeAppStreamEvent, type AppStreamEvent } from "../../../../shared/app-events";
import { apiFetch } from "./client";
import { observeStream } from "./stream";

/** One app-wide subscription, independent of the selected screen. */
export function useAppEvents(onEvent: (event: AppStreamEvent) => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    let controller: AbortController | undefined;
    const connect = () => {
      controller?.abort();
      const signal = (controller = new AbortController()).signal;
      void observeStream<AppStreamEvent>({
        signal,
        onEvent: event => handler.current(event),
      }, { fetch: (path, init) => apiFetch(path, { ...init, timeoutMs: 0 }) },
      APP_EVENTS_PATH, buffer => consumeSse(buffer, false, decodeAppStreamEvent));
    };
    connect();
    // Native may suspend the socket while backgrounded; resume from a fresh list snapshot.
    let state = AppState.currentState;
    const subscription = Platform.OS === "web" ? undefined : AppState.addEventListener("change", next => {
      if (next === "active" && state !== "active") connect();
      state = next;
    });
    return () => { subscription?.remove(); controller?.abort(); };
  }, []);
}
