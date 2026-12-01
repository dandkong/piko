import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { consumeSse } from "../../../../../shared/sse";
import { decodeConversationNotice, type ConversationNotice } from "../../../../../shared/conversation-notices";
import { apiFetch } from "../../api/client";
import { observeStream } from "./transport";

/** The app observes lightweight notices independently of the visible conversation. */
export function useConversationNotices(onNotice: (notice: ConversationNotice) => void) {
  const handler = useRef(onNotice);
  handler.current = onNotice;
  useEffect(() => {
    let controller: AbortController | undefined;
    const lastReply = new Map<string | null, bigint>();
    const connect = () => {
      controller?.abort();
      const signal = (controller = new AbortController()).signal;
      void observeStream<ConversationNotice>({
        signal,
        onEvent: notice => {
          if (notice.type === "reply-completed") {
            const id = BigInt(notice.replyId);
            if ((lastReply.get(notice.conversationId) ?? 0n) >= id) return;
            lastReply.set(notice.conversationId, id);
          }
          handler.current(notice);
        },
      }, { fetch: (path, init) => apiFetch(path, { ...init, timeoutMs: 0 }) },
      "/api/conversation-events", buffer => consumeSse(buffer, false, decodeConversationNotice));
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
