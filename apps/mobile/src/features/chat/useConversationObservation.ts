import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type {
  ConversationResponse,
  ConversationActivity,
  SubmissionReceipt,
  StreamEvent,
} from "../../../../../shared/chat";
import { checkHealth, observe } from "./api";

// Invalidate readiness without tearing down the conversation stream or resubmitting input.
const readinessListeners = new Set<() => void>();
export function refreshModelReadiness() {
  for (const refresh of readinessListeners) refresh();
}

type MessageEvent = Extract<StreamEvent, { type: "message" }>;

/** Observe the selected conversation in all app states; reconnecting never resubmits input. */
export function useConversationObservation(
  conversationId: string | undefined,
  enabled: boolean,
  onSnapshot: (snapshot: ConversationResponse) => void,
  onMessage: (event: MessageEvent) => void,
  onActivity: (activity: ConversationActivity) => void,
  onRunEnd: (submissions: readonly SubmissionReceipt[]) => void,
  onError: (error: string) => void,
  onDeleted: () => void,
) {
  const [resumeGeneration, setResumeGeneration] = useState(0);
  const reconnect = useCallback(() => setResumeGeneration(value => value + 1), []);
  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const version = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    let previous = AppState.currentState;
    const listener = AppState.addEventListener("change", (state) => {
      // A suspended socket can look open while no longer receiving data.
      // Reconnect on return to obtain an authoritative snapshot immediately.
      if (state === "active" && previous !== "active") setResumeGeneration(value => value + 1);
      previous = state;
    });
    return () => listener.remove();
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let active = true;
    let checkedHealth = false;
    let reconnectDeadline: ReturnType<typeof setTimeout> | undefined;
    const clearDeadline = () => {
      clearTimeout(reconnectDeadline);
      reconnectDeadline = undefined;
    };
    const noteConnectionDelay = () => {
      reconnectDeadline ??= setTimeout(() => {
        if (active) onError("Could not refresh the conversation connection.");
      }, 8000);
    };
    let revision = 0;
    const refresh = () => {
      const current = ++revision;
      void checkHealth(conversationId).then(value => {
        if (active && current === revision) setModelReady(value.modelReady);
      }).catch(() => { /* Keep the last snapshot on a failed refresh. */ });
    };
    readinessListeners.add(refresh);
    const health = async () => {
      const current = ++revision;
      try {
        const value = await checkHealth(conversationId);
        if (!active) return;
        if (current === revision) setModelReady(value.modelReady);
        setConnected(true);
        checkedHealth = true;
      } catch {
        if (active) {
          checkedHealth = false;
          setConnected(false);
          setReconnecting(true);
          noteConnectionDelay();
        }
      }
    };
    void (async () => {
      await health();
      if (!active) return;
      await observe(
        {
          signal: controller.signal,
          onReconnecting: (value) => {
            if (!active) return;
            setReconnecting(value);
            if (value) {
              checkedHealth = false;
              noteConnectionDelay();
              setConnected(false);
              onActivity({ kind: "idle" });
            } else if (!checkedHealth) {
              checkedHealth = true;
              void health();
            }
          },
          onEvent: (event) => {
            if (!active) return;
            version.current++;
            switch (event.type) {
              case "deleted":
                active = false;
                setConnected(false);
                setReconnecting(false);
                onDeleted();
                controller.abort();
                break;
              case "snapshot": clearDeadline(); onSnapshot(event.conversation); break;
              case "message": onMessage(event); break;
              case "run-end": onRunEnd(event.submissions); break;
              case "activity": onActivity(event.activity); break;
              case "error": onError(event.message); break;
              default: { const exhaustive: never = event; return exhaustive; }
            }
          },
        },
        conversationId,
      );
    })();
    return () => {
      active = false;
      readinessListeners.delete(refresh);
      clearDeadline();
      controller.abort();
      onActivity({ kind: "idle" });
    };
  }, [conversationId, enabled, resumeGeneration, onSnapshot, onMessage, onActivity, onRunEnd, onError, onDeleted]);
  return { connected, reconnecting, modelReady, version, reconnect };
}
